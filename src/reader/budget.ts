import type pg from "pg";

export interface GeminiLimits {
  perDay: number;
  perMonth: number;
  perAddress: number;
}

/**
 * Keeps Gemini from becoming expensive: every request is counted in the database before it is sent.
 * When a limit is reached, or the count cannot be kept, no request goes out and the server reads alone.
 */
export class GeminiBudget {
  private readonly memory = new Map<string, number>();
  private readonly addresses = new Map<string, number>();
  private today = "";
  private ready?: Promise<unknown>;

  /** `pool` is undefined only without a database; `countInMemory` allows that outside production. */
  constructor(
    private readonly limits: GeminiLimits,
    private readonly pool: pg.Pool | undefined,
    private readonly countInMemory: boolean
  ) {}

  async take(address: string): Promise<boolean> {
    const day = new Date().toISOString().slice(0, 10);
    if (day !== this.today) {
      this.today = day;
      this.addresses.clear();
    }
    const own = this.addresses.get(address) ?? 0;
    if (own >= this.limits.perAddress) return false;
    this.addresses.set(address, own + 1);
    const periods: Array<[string, number]> = [
      [day, this.limits.perDay],
      [day.slice(0, 7), this.limits.perMonth],
    ];
    try {
      if (this.pool) return await this.takeInDatabase(this.pool, periods);
    } catch (error) {
      console.error("[@Splittel] Gemini is off, its requests cannot be counted:", (error as Error).message);
      return false;
    }
    if (!this.countInMemory || periods.some(([p, limit]) => (this.memory.get(p) ?? 0) >= limit)) return false;
    for (const [period] of periods) this.memory.set(period, (this.memory.get(period) ?? 0) + 1);
    return true;
  }

  private async takeInDatabase(pool: pg.Pool, periods: Array<[string, number]>): Promise<boolean> {
    this.ready ??= pool
      .query("CREATE TABLE IF NOT EXISTS gemini_usage (period TEXT PRIMARY KEY, used INTEGER NOT NULL)")
      .catch((error: unknown) => {
        this.ready = undefined;
        throw error;
      });
    await this.ready;
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      for (const [period, limit] of periods) {
        const counted =
          limit > 0 &&
          (await client.query(
            `INSERT INTO gemini_usage AS u (period, used) VALUES ($1, 1)
             ON CONFLICT (period) DO UPDATE SET used = u.used + 1 WHERE u.used < $2 RETURNING used`,
            [period, limit]
          ));
        if (!counted || counted.rowCount === 0) {
          await client.query("ROLLBACK");
          return false;
        }
      }
      await client.query("COMMIT");
      return true;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
}
