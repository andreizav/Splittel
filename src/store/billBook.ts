import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import type pg from "pg";
import { applyOp, computeSplit, needsKey, type Bill, type BillOp } from "../core/bill.js";
import type { NewBill } from "../core/schema.js";
import type { LiveMessage, RedisBillSync } from "../storage/redisSync.js";

/** Shared bills disappear this long after their last change; the privacy policy promises it. */
export const KEEP_DAYS = 90;

// Letters and digits only: messengers cut "-" and "_" off the end of a link.
const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function randomCode(length: number): string {
  return Array.from({ length }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
}

/** Long enough that nobody opens a stranger's bill by guessing. */
export const newBillId = (): string => randomCode(16);

const hash = (key: string): string => createHash("sha256").update(key).digest("hex");

interface Row {
  bill: Bill;
  keyHash: string;
}

export type OpResult =
  | { ok: true; bill: Bill }
  | { ok: false; reason: "not_found" | "not_author" | "invalid" };

/**
 * Keeps shared bills. Whoever has the link may open a bill and mark dishes; the key that only
 * the author's phone knows is needed to change the lines or to delete the bill.
 */
export class BillBook {
  private readonly memory = new Map<string, Row>();
  private lastPurge = 0;

  constructor(
    private readonly pool: pg.Pool | undefined,
    private readonly sync: RedisBillSync,
    /** Called for every bill that was erased because of its age. */
    private readonly onExpired: (id: string) => Promise<void> = async () => undefined
  ) {}

  async initialize(): Promise<void> {
    await this.pool?.query(`
      CREATE TABLE IF NOT EXISTS app_bills (
        id TEXT PRIMARY KEY,
        key_hash TEXT NOT NULL,
        payload JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_app_bills_updated_at ON app_bills (updated_at);
    `);
    await this.purgeOld();
  }

  async create(input: NewBill): Promise<{ bill: Bill; key: string }> {
    const { author, items, ...rest } = input;
    return this.add({
      ...rest,
      id: newBillId(),
      rev: 1,
      items: items.map((i, index) => ({
        id: String(index + 1),
        name: i.name,
        qty: i.qty,
        price: i.price,
        claims: [],
      })),
      people: author ? [author] : [],
      createdAt: new Date().toISOString(),
    });
  }

  /** Stores a ready bill, for example one that was made in a chat. */
  async add(bill: Bill): Promise<{ bill: Bill; key: string }> {
    const key = randomCode(24);
    const row: Row = { bill, keyHash: hash(key) };
    if (this.pool) {
      await this.pool.query(
        `INSERT INTO app_bills (id, key_hash, payload) VALUES ($1, $2, $3::jsonb)
         ON CONFLICT (id) DO NOTHING`,
        [bill.id, row.keyHash, JSON.stringify(bill)]
      );
    } else {
      this.memory.set(bill.id, row);
    }
    await this.purgeOld();
    return { bill, key };
  }

  async get(id: string): Promise<Bill | undefined> {
    if (!this.pool) return this.memory.get(id)?.bill;
    const found = await this.pool.query<{ payload: Bill }>(
      `SELECT payload FROM app_bills WHERE id = $1`,
      [id]
    );
    return found.rows[0]?.payload;
  }

  /** The row is locked for the change, so two friends tapping at once never lose a mark. */
  async apply(id: string, op: BillOp, key?: string): Promise<OpResult> {
    const result = this.pool
      ? await this.applyInDatabase(this.pool, id, op, key)
      : this.applyInMemory(id, op, key);
    if (result.ok) await this.sync.publishLive(id, { bill: result.bill });
    return result;
  }

  async remove(id: string, key?: string): Promise<OpResult> {
    const bill = await this.get(id);
    if (!bill) return { ok: false, reason: "not_found" };
    const removed = this.pool
      ? ((
          await this.pool.query(`DELETE FROM app_bills WHERE id = $1 AND key_hash = $2`, [
            id,
            hash(key ?? ""),
          ])
        ).rowCount ?? 0) > 0
      : matches(this.memory.get(id)!, key) && this.memory.delete(id);
    if (!removed) return { ok: false, reason: "not_author" };
    await this.sync.publishLive(id, { bill: null });
    return { ok: true, bill };
  }

  subscribe(id: string, listener: (message: LiveMessage) => void): () => void {
    return this.sync.subscribeLive(id, listener);
  }

  private applyInMemory(id: string, op: BillOp, key?: string): OpResult {
    const row = this.memory.get(id);
    const result = decide(row, op, key);
    if (row && result.ok) row.bill = result.bill;
    return result;
  }

  private async applyInDatabase(
    pool: pg.Pool,
    id: string,
    op: BillOp,
    key?: string
  ): Promise<OpResult> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const found = await client.query<{ payload: Bill; key_hash: string }>(
        `SELECT payload, key_hash FROM app_bills WHERE id = $1 FOR UPDATE`,
        [id]
      );
      const row = found.rows[0];
      const result = decide(row && { bill: row.payload, keyHash: row.key_hash }, op, key);
      if (result.ok) {
        await client.query(
          `UPDATE app_bills SET payload = $2::jsonb, updated_at = NOW() WHERE id = $1`,
          [id, JSON.stringify(result.bill)]
        );
      }
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  /** At start and then at most once a day, when somebody makes a new bill. */
  private async purgeOld(): Promise<void> {
    const now = Date.now();
    if (!this.pool || now - this.lastPurge < 24 * 3600 * 1000) return;
    this.lastPurge = now;
    const erased = await this.pool.query<{ id: string }>(
      `DELETE FROM app_bills WHERE updated_at < NOW() - make_interval(days => $1) RETURNING id`,
      [KEEP_DAYS]
    );
    for (const { id } of erased.rows) await this.onExpired(id);
  }
}

function matches(row: Row, key: string | undefined): boolean {
  return timingSafeEqual(Buffer.from(hash(key ?? "")), Buffer.from(row.keyHash));
}

function decide(row: Row | undefined, op: BillOp, key: string | undefined): OpResult {
  if (!row) return { ok: false, reason: "not_found" };
  if (needsKey(op) && !matches(row, key)) return { ok: false, reason: "not_author" };
  const bill = applyOp(row.bill, op);
  if (!bill || computeSplit(bill).total < 0) return { ok: false, reason: "invalid" };
  return { ok: true, bill };
}
