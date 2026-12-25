import { createHash, randomUUID } from "node:crypto";
import type pg from "pg";
import { toMinor, type Bill } from "../core/bill.js";
import {
  classifyReceiptItemCategory,
  cleanDishName,
  sanitizePiiText,
  sanitizeRestaurantName,
  type DbItemCategory,
} from "../domain/anonymizer.js";
import type { ParsedReceiptData } from "../domain/receiptParser.js";
import type { ParsedBillBoard } from "../domain/types.js";
import { normalizeReceiptDate, normalizeReceiptTime } from "../reader/receipt.js";

export type PublicReceiptSource = "scan" | "bill" | "mcp";
export type PublicReceiptEngine = "gemini" | "tesseract" | "manual";

export interface ReceiptPublicMeta {
  scanId?: string;
  receiptDate?: string;
  receiptTime?: string;
  venueCity?: string;
  venueAddress?: string;
  ocrEngine?: PublicReceiptEngine;
}

export interface PublicReceiptItemRecord {
  item_name: string;
  item_name_norm: string;
  category: DbItemCategory;
  quantity: number;
  unit_price_minor: number;
  line_total_minor: number;
  currency: string;
}

export interface PublicReceiptRecord {
  id: string;
  source_ref_hash: string | null;
  source: PublicReceiptSource;
  ocr_engine: PublicReceiptEngine;
  verified_by_user: boolean;
  restaurant_name: string | null;
  restaurant_name_norm: string | null;
  venue_city: string | null;
  venue_city_norm: string | null;
  venue_address: string | null;
  receipt_date: string | null;
  receipt_time: string | null;
  currency: string;
  language: string | null;
  items_count: number;
  subtotal_minor: number;
  service_minor: number;
  tax_minor: number;
  discount_minor: number;
  extra_minor: number;
  tip_percent: number | null;
  total_minor: number;
  seats: number | null;
  created_at: string;
  updated_at: string;
  items: PublicReceiptItemRecord[];
}

export interface PriceQueryFilter {
  restaurant?: string;
  city?: string;
  dish?: string;
  category?: DbItemCategory;
  currency?: string;
  fromDate?: string;
  toDate?: string;
  verifiedOnly?: boolean;
  limit?: number;
}

export interface DishPriceSummary {
  restaurant_name: string | null;
  venue_city: string | null;
  item_name: string;
  category: DbItemCategory;
  currency: string;
  samples: number;
  avg_unit_price_minor: number;
  min_unit_price_minor: number;
  max_unit_price_minor: number;
  last_receipt_date: string | null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const hashBillRef = (billId: string): string =>
  createHash("sha256").update(`public-bill:${billId}`).digest("hex");

function normalizeLookup(value: string | null): string | null {
  if (!value) return null;
  const normalized = value
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/["'״׳`«»„“”]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return normalized || null;
}

function cleanVenueField(raw: string | undefined | null, participants: string[], max: number): string | null {
  if (!raw) return null;
  const cleaned = sanitizePiiText(raw.replace(/\s+/g, " ").trim(), participants)
    .slice(0, max)
    .trim();
  return cleaned || null;
}

function normalizeEngine(raw: string | undefined): PublicReceiptEngine {
  if (raw === "gemini") return "gemini";
  if (raw === "tesseract") return "tesseract";
  return "manual";
}

function sanitizeItems(
  rawItems: Array<{ name: string; qty: number; lineTotalMinor: number }>,
  currency: string,
  participants: string[]
): PublicReceiptItemRecord[] {
  const out: PublicReceiptItemRecord[] = [];
  for (const raw of rawItems) {
    const qty = Math.max(1, Math.min(99, Math.round(raw.qty || 1)));
    const lineTotalMinor = Math.max(0, Math.round(raw.lineTotalMinor));
    if (lineTotalMinor <= 0) continue;
    const cleaned = cleanDishName(raw.name, participants).slice(0, 120).trim();
    if (!cleaned || cleaned === "Menu Item") continue;
    const norm = normalizeLookup(cleaned);
    if (!norm) continue;
    out.push({
      item_name: cleaned,
      item_name_norm: norm,
      category: classifyReceiptItemCategory(cleaned),
      quantity: qty,
      unit_price_minor: Math.round(lineTotalMinor / qty),
      line_total_minor: lineTotalMinor,
      currency,
    });
  }
  return out;
}

interface WritePayload {
  sourceRefHash: string | null;
  claimScanId?: string;
  source: PublicReceiptSource;
  ocrEngine: PublicReceiptEngine;
  hasExplicitEngine: boolean;
  verifiedByUser: boolean;
  restaurantName: string | null;
  restaurantNameNorm: string | null;
  venueCity: string | null;
  venueCityNorm: string | null;
  venueAddress: string | null;
  receiptDate: string | null;
  receiptTime: string | null;
  currency: string;
  language: string | null;
  items: PublicReceiptItemRecord[];
  subtotalMinor: number;
  serviceMinor: number;
  taxMinor: number;
  discountMinor: number;
  extraMinor: number;
  tipPercent: number | null;
  totalMinor: number;
  seats: number | null;
}

/**
 * Stores strictly anonymized, public receipt & restaurant menu pricing data for
 * future cross-restaurant price queries. Contains zero personal data and has no
 * foreign key or reversible link to private shared bills.
 */
export class PriceCatalog {
  private readonly memory = new Map<string, PublicReceiptRecord>();

  constructor(private readonly pool: pg.Pool | undefined) {}

  async initialize(): Promise<void> {
    if (!this.pool) return;
    await this.pool.query(`
      DO $$ BEGIN
        CREATE TYPE item_category AS ENUM ('mains', 'drinks', 'desserts', 'starters', 'other');
      EXCEPTION
        WHEN duplicate_object THEN NULL;
      END $$;

      CREATE TABLE IF NOT EXISTS public_receipts (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        source_ref_hash TEXT UNIQUE,
        source TEXT NOT NULL DEFAULT 'scan',
        ocr_engine TEXT NOT NULL DEFAULT 'manual',
        verified_by_user BOOLEAN NOT NULL DEFAULT FALSE,
        restaurant_name TEXT NULL,
        restaurant_name_norm TEXT NULL,
        venue_city TEXT NULL,
        venue_city_norm TEXT NULL,
        venue_address TEXT NULL,
        receipt_date DATE NULL,
        receipt_time VARCHAR(5) NULL,
        currency VARCHAR(8) NOT NULL,
        language VARCHAR(8) NULL,
        items_count INTEGER NOT NULL DEFAULT 0 CHECK (items_count >= 0),
        subtotal_minor BIGINT NOT NULL DEFAULT 0 CHECK (subtotal_minor >= 0),
        service_minor BIGINT NOT NULL DEFAULT 0 CHECK (service_minor >= 0),
        tax_minor BIGINT NOT NULL DEFAULT 0 CHECK (tax_minor >= 0),
        discount_minor BIGINT NOT NULL DEFAULT 0 CHECK (discount_minor >= 0),
        extra_minor BIGINT NOT NULL DEFAULT 0,
        tip_percent NUMERIC(5,2) NULL,
        total_minor BIGINT NOT NULL DEFAULT 0 CHECK (total_minor >= 0),
        seats INTEGER NULL CHECK (seats IS NULL OR seats >= 1),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_public_receipts_restaurant_date
        ON public_receipts (restaurant_name_norm, receipt_date DESC);
      CREATE INDEX IF NOT EXISTS idx_public_receipts_city_date
        ON public_receipts (venue_city_norm, receipt_date DESC);
      CREATE INDEX IF NOT EXISTS idx_public_receipts_currency_date
        ON public_receipts (currency, receipt_date DESC);

      CREATE TABLE IF NOT EXISTS public_receipt_items (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        receipt_id UUID NOT NULL REFERENCES public_receipts(id) ON DELETE CASCADE,
        restaurant_name TEXT NULL,
        restaurant_name_norm TEXT NULL,
        venue_city TEXT NULL,
        venue_city_norm TEXT NULL,
        receipt_date DATE NULL,
        item_name TEXT NOT NULL,
        item_name_norm TEXT NOT NULL,
        category item_category NOT NULL DEFAULT 'other',
        quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 1),
        unit_price_minor BIGINT NOT NULL CHECK (unit_price_minor >= 0),
        line_total_minor BIGINT NOT NULL CHECK (line_total_minor >= 0),
        currency VARCHAR(8) NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_public_receipt_items_receipt_id
        ON public_receipt_items (receipt_id);
      CREATE INDEX IF NOT EXISTS idx_public_receipt_items_restaurant_dish
        ON public_receipt_items (restaurant_name_norm, item_name_norm, currency);
      CREATE INDEX IF NOT EXISTS idx_public_receipt_items_dish_currency_date
        ON public_receipt_items (item_name_norm, currency, receipt_date DESC);
      CREATE INDEX IF NOT EXISTS idx_public_receipt_items_category_currency
        ON public_receipt_items (category, currency, receipt_date DESC);
    `);
  }

  /** Records a raw receipt scan before the user reviews it. Returns the public receipt UUID. */
  async recordScan(parsed: ParsedReceiptData, fallbackCurrency: string): Promise<string | undefined> {
    const currency = (parsed.detectedCurrency ?? fallbackCurrency).trim().toUpperCase().slice(0, 8);
    const minor = (n: number | undefined) => Math.max(0, toMinor(Math.max(0, n ?? 0), currency));
    const items = sanitizeItems(
      parsed.items.map((i) => ({
        name: i.item_name,
        qty: i.quantity ?? 1,
        lineTotalMinor: minor(i.line_total ?? i.price * (i.quantity ?? 1)),
      })),
      currency,
      []
    );
    if (items.length === 0) return undefined;

    const restaurantName = sanitizeRestaurantName(parsed.title, []);
    const venueCity = cleanVenueField(parsed.venueCity, [], 80);
    const venueAddress = cleanVenueField(parsed.venueAddress, [], 140);
    const receiptDate = parsed.receiptDate ? normalizeReceiptDate(parsed.receiptDate) ?? null : null;
    const receiptTime = parsed.receiptTime ? normalizeReceiptTime(parsed.receiptTime) ?? null : null;
    const subtotalMinor = items.reduce((sum, i) => sum + i.line_total_minor, 0);
    const serviceMinor = minor(parsed.serviceCharge);
    const taxMinor = minor(parsed.taxAmount);
    const discountMinor = minor(parsed.discount);
    const extraMinor = serviceMinor + taxMinor - discountMinor;
    const printedTotal = minor(parsed.total);
    const totalMinor = printedTotal > 0 ? printedTotal : Math.max(0, subtotalMinor + extraMinor);

    return this.write({
      sourceRefHash: null,
      source: "scan",
      ocrEngine: normalizeEngine(parsed.ocrEngine),
      hasExplicitEngine: true,
      verifiedByUser: false,
      restaurantName,
      restaurantNameNorm: normalizeLookup(restaurantName),
      venueCity,
      venueCityNorm: normalizeLookup(venueCity),
      venueAddress,
      receiptDate,
      receiptTime,
      currency,
      language: null,
      items,
      subtotalMinor,
      serviceMinor,
      taxMinor,
      discountMinor,
      extraMinor,
      tipPercent: null,
      totalMinor,
      seats: null,
    });
  }

  /**
   * Upserts a user-verified shared bill into the public restaurant price catalog.
   * When `meta.scanId` matches an unclaimed scan row, upgrades that row in place so
   * scanning and saving the same receipt never creates duplicate records.
   */
  async recordBill(bill: Bill, meta?: ReceiptPublicMeta): Promise<string | undefined> {
    const currency = bill.currency.trim().toUpperCase().slice(0, 8);
    const participants = bill.people;
    const items = sanitizeItems(
      bill.items.map((i) => ({ name: i.name, qty: i.qty, lineTotalMinor: i.price })),
      currency,
      participants
    );
    if (items.length === 0) return undefined;

    const restaurantName = sanitizeRestaurantName(bill.title, participants);
    const venueCity = cleanVenueField(meta?.venueCity, participants, 80);
    const venueAddress = cleanVenueField(meta?.venueAddress, participants, 140);
    const receiptDate = meta?.receiptDate ? normalizeReceiptDate(meta.receiptDate) ?? null : null;
    const receiptTime = meta?.receiptTime ? normalizeReceiptTime(meta.receiptTime) ?? null : null;
    const subtotalMinor = items.reduce((sum, i) => sum + i.line_total_minor, 0);
    const tipMinor = Math.round((subtotalMinor * bill.tipPercent) / 100);
    const totalMinor = Math.max(0, subtotalMinor + bill.extra + tipMinor);
    const claimScanId = meta?.scanId && UUID_RE.test(meta.scanId) ? meta.scanId : undefined;

    return this.write({
      sourceRefHash: hashBillRef(bill.id),
      claimScanId,
      source: "bill",
      ocrEngine: normalizeEngine(meta?.ocrEngine),
      hasExplicitEngine: Boolean(meta?.ocrEngine),
      verifiedByUser: true,
      restaurantName,
      restaurantNameNorm: normalizeLookup(restaurantName),
      venueCity,
      venueCityNorm: normalizeLookup(venueCity),
      venueAddress,
      receiptDate,
      receiptTime,
      currency,
      language: bill.lang ?? null,
      items,
      subtotalMinor,
      serviceMinor: 0,
      taxMinor: 0,
      discountMinor: 0,
      extraMinor: bill.extra,
      tipPercent: Number(bill.tipPercent.toFixed(2)),
      totalMinor,
      seats: bill.seats > 0 ? bill.seats : null,
    });
  }

  /** Records a bill created via MCP chat tools. */
  async recordMcpBill(board: ParsedBillBoard): Promise<string | undefined> {
    const currency = board.currency.trim().toUpperCase().slice(0, 8);
    const participants = board.people;
    const items = sanitizeItems(
      board.raw_items.map((i) => {
        const qty = Math.max(1, Math.round(i.quantity ?? 1));
        return {
          name: i.item_name,
          qty,
          lineTotalMinor: Math.max(0, toMinor(i.price * qty, currency)),
        };
      }),
      currency,
      participants
    );
    if (items.length === 0) return undefined;

    const restaurantName = sanitizeRestaurantName(board.title, participants);
    const subtotalMinor = items.reduce((sum, i) => sum + i.line_total_minor, 0);
    const taxMinor = Math.max(0, toMinor(board.tax_amount ?? 0, currency));
    const totalMinor = Math.max(0, toMinor(board.grand_total, currency));

    return this.write({
      sourceRefHash: hashBillRef(board.bill_id),
      source: "mcp",
      ocrEngine: "manual",
      hasExplicitEngine: true,
      verifiedByUser: true,
      restaurantName,
      restaurantNameNorm: normalizeLookup(restaurantName),
      venueCity: null,
      venueCityNorm: null,
      venueAddress: null,
      receiptDate: null,
      receiptTime: null,
      currency,
      language: null,
      items,
      subtotalMinor,
      serviceMinor: 0,
      taxMinor,
      discountMinor: 0,
      extraMinor: taxMinor,
      tipPercent: Number((board.tip_percentage ?? 0).toFixed(2)),
      totalMinor: totalMinor > 0 ? totalMinor : subtotalMinor + taxMinor,
      seats: board.people.length > 0 ? board.people.length : null,
    });
  }

  /** Clears the one-way link hash when a private bill is deleted, keeping anonymized prices. */
  async detachBill(billId: string): Promise<void> {
    const ref = hashBillRef(billId);
    if (this.pool) {
      await this.pool.query(
        `UPDATE public_receipts SET source_ref_hash = NULL, updated_at = NOW() WHERE source_ref_hash = $1`,
        [ref]
      );
      return;
    }
    for (const rec of this.memory.values()) {
      if (rec.source_ref_hash === ref) {
        rec.source_ref_hash = null;
        rec.updated_at = new Date().toISOString();
      }
    }
  }

  /** Aggregated dish prices across restaurants with optional filters. */
  async queryPrices(filter: PriceQueryFilter = {}): Promise<DishPriceSummary[]> {
    const limit = Math.max(1, Math.min(500, Math.round(filter.limit ?? 100)));
    const restaurantNorm = filter.restaurant ? normalizeLookup(filter.restaurant) : null;
    const cityNorm = filter.city ? normalizeLookup(filter.city) : null;
    const dishNorm = filter.dish ? normalizeLookup(filter.dish) : null;
    const currency = filter.currency ? filter.currency.trim().toUpperCase().slice(0, 8) : null;
    const fromDate = filter.fromDate ? normalizeReceiptDate(filter.fromDate) ?? null : null;
    const toDate = filter.toDate ? normalizeReceiptDate(filter.toDate) ?? null : null;

    if (!this.pool) {
      return this.queryInMemory({
        restaurantNorm,
        cityNorm,
        dishNorm,
        category: filter.category ?? null,
        currency,
        fromDate,
        toDate,
        verifiedOnly: Boolean(filter.verifiedOnly),
        limit,
      });
    }

    const conditions: string[] = [];
    const params: unknown[] = [];
    const add = (value: unknown) => {
      params.push(value);
      return `$${params.length}`;
    };

    if (restaurantNorm) conditions.push(`i.restaurant_name_norm LIKE '%' || ${add(restaurantNorm)} || '%'`);
    if (cityNorm) conditions.push(`i.venue_city_norm LIKE '%' || ${add(cityNorm)} || '%'`);
    if (dishNorm) conditions.push(`i.item_name_norm LIKE '%' || ${add(dishNorm)} || '%'`);
    if (filter.category) conditions.push(`i.category = ${add(filter.category)}::item_category`);
    if (currency) conditions.push(`i.currency = ${add(currency)}`);
    if (fromDate) conditions.push(`i.receipt_date >= ${add(fromDate)}::date`);
    if (toDate) conditions.push(`i.receipt_date <= ${add(toDate)}::date`);
    if (filter.verifiedOnly) conditions.push(`r.verified_by_user = TRUE`);

    const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const limitParam = add(limit);

    const res = await this.pool.query<{
      restaurant_name: string | null;
      venue_city: string | null;
      item_name: string;
      category: DbItemCategory;
      currency: string;
      samples: string;
      avg_unit_price_minor: string;
      min_unit_price_minor: string;
      max_unit_price_minor: string;
      last_receipt_date: string | null;
    }>(
      `SELECT
         MAX(i.restaurant_name) AS restaurant_name,
         MAX(i.venue_city) AS venue_city,
         MAX(i.item_name) AS item_name,
         i.category,
         i.currency,
         COUNT(*)::bigint AS samples,
         ROUND(AVG(i.unit_price_minor))::bigint AS avg_unit_price_minor,
         MIN(i.unit_price_minor)::bigint AS min_unit_price_minor,
         MAX(i.unit_price_minor)::bigint AS max_unit_price_minor,
         to_char(MAX(i.receipt_date), 'YYYY-MM-DD') AS last_receipt_date
       FROM public_receipt_items i
       JOIN public_receipts r ON r.id = i.receipt_id
       ${where}
       GROUP BY i.restaurant_name_norm, i.venue_city_norm, i.item_name_norm, i.category, i.currency
       ORDER BY samples DESC, last_receipt_date DESC NULLS LAST, item_name ASC
       LIMIT ${limitParam}`,
      params
    );

    return res.rows.map((row) => ({
      restaurant_name: row.restaurant_name,
      venue_city: row.venue_city,
      item_name: row.item_name,
      category: row.category,
      currency: row.currency,
      samples: Number(row.samples),
      avg_unit_price_minor: Number(row.avg_unit_price_minor),
      min_unit_price_minor: Number(row.min_unit_price_minor),
      max_unit_price_minor: Number(row.max_unit_price_minor),
      last_receipt_date: row.last_receipt_date,
    }));
  }

  /** Inspection helper mainly for tests and diagnostics. */
  async listReceipts(): Promise<PublicReceiptRecord[]> {
    if (!this.pool) {
      return [...this.memory.values()].map((r) => ({ ...r, items: r.items.map((i) => ({ ...i })) }));
    }
    const receiptsRes = await this.pool.query<Record<string, unknown>>(
      `SELECT
         id, source_ref_hash, source, ocr_engine, verified_by_user,
         restaurant_name, restaurant_name_norm, venue_city, venue_city_norm, venue_address,
         to_char(receipt_date, 'YYYY-MM-DD') AS receipt_date, receipt_time,
         currency, language, items_count, subtotal_minor, service_minor, tax_minor,
         discount_minor, extra_minor, tip_percent, total_minor, seats, created_at, updated_at
       FROM public_receipts
       ORDER BY created_at DESC`
    );
    const itemsRes = await this.pool.query<Record<string, unknown>>(
      `SELECT receipt_id, item_name, item_name_norm, category, quantity, unit_price_minor, line_total_minor, currency
       FROM public_receipt_items`
    );
    const byReceipt = new Map<string, PublicReceiptItemRecord[]>();
    for (const row of itemsRes.rows) {
      const rid = String(row.receipt_id);
      const list = byReceipt.get(rid) ?? [];
      list.push({
        item_name: String(row.item_name),
        item_name_norm: String(row.item_name_norm),
        category: row.category as DbItemCategory,
        quantity: Number(row.quantity),
        unit_price_minor: Number(row.unit_price_minor),
        line_total_minor: Number(row.line_total_minor),
        currency: String(row.currency),
      });
      byReceipt.set(rid, list);
    }
    return receiptsRes.rows.map((r) => ({
      id: String(r.id),
      source_ref_hash: (r.source_ref_hash as string | null) ?? null,
      source: r.source as PublicReceiptSource,
      ocr_engine: r.ocr_engine as PublicReceiptEngine,
      verified_by_user: Boolean(r.verified_by_user),
      restaurant_name: (r.restaurant_name as string | null) ?? null,
      restaurant_name_norm: (r.restaurant_name_norm as string | null) ?? null,
      venue_city: (r.venue_city as string | null) ?? null,
      venue_city_norm: (r.venue_city_norm as string | null) ?? null,
      venue_address: (r.venue_address as string | null) ?? null,
      receipt_date: (r.receipt_date as string | null) ?? null,
      receipt_time: (r.receipt_time as string | null) ?? null,
      currency: String(r.currency),
      language: (r.language as string | null) ?? null,
      items_count: Number(r.items_count),
      subtotal_minor: Number(r.subtotal_minor),
      service_minor: Number(r.service_minor),
      tax_minor: Number(r.tax_minor),
      discount_minor: Number(r.discount_minor),
      extra_minor: Number(r.extra_minor),
      tip_percent: r.tip_percent === null ? null : Number(r.tip_percent),
      total_minor: Number(r.total_minor),
      seats: r.seats === null ? null : Number(r.seats),
      created_at: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
      updated_at: r.updated_at instanceof Date ? r.updated_at.toISOString() : String(r.updated_at),
      items: byReceipt.get(String(r.id)) ?? [],
    }));
  }

  private async write(data: WritePayload): Promise<string> {
    if (!this.pool) {
      return this.writeInMemory(data);
    }
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      let receiptId: string | undefined;
      let resolvedRestaurant = data.restaurantName;
      let resolvedRestaurantNorm = data.restaurantNameNorm;
      let resolvedCity = data.venueCity;
      let resolvedCityNorm = data.venueCityNorm;
      let resolvedDate = data.receiptDate;

      const assignMeta = (row: {
        id: string;
        restaurant_name: string | null;
        restaurant_name_norm: string | null;
        venue_city: string | null;
        venue_city_norm: string | null;
        receipt_date: string | null;
      }) => {
        receiptId = row.id;
        resolvedRestaurant = row.restaurant_name;
        resolvedRestaurantNorm = row.restaurant_name_norm;
        resolvedCity = row.venue_city;
        resolvedCityNorm = row.venue_city_norm;
        resolvedDate = row.receipt_date;
      };

      const returningCols = `id, restaurant_name, restaurant_name_norm, venue_city, venue_city_norm, to_char(receipt_date, 'YYYY-MM-DD') AS receipt_date`;

      if (data.claimScanId && data.sourceRefHash) {
        const claimed = await client.query(
          `UPDATE public_receipts SET
             source_ref_hash = $2,
             source = $3,
             ocr_engine = CASE WHEN $4 THEN $5 ELSE ocr_engine END,
             verified_by_user = $6,
             restaurant_name = COALESCE($7, restaurant_name),
             restaurant_name_norm = COALESCE($8, restaurant_name_norm),
             venue_city = COALESCE($9, venue_city),
             venue_city_norm = COALESCE($10, venue_city_norm),
             venue_address = COALESCE($11, venue_address),
             receipt_date = COALESCE($12::date, receipt_date),
             receipt_time = COALESCE($13, receipt_time),
             currency = $14,
             language = COALESCE($15, language),
             items_count = $16,
             subtotal_minor = $17::bigint,
             service_minor = COALESCE(NULLIF($18::bigint, 0), service_minor),
             tax_minor = COALESCE(NULLIF($19::bigint, 0), tax_minor),
             discount_minor = COALESCE(NULLIF($20::bigint, 0), discount_minor),
             extra_minor = $21::bigint,
             tip_percent = $22::numeric,
             total_minor = $23::bigint,
             seats = COALESCE($24, seats),
             updated_at = NOW()
           WHERE id = $1::uuid AND source_ref_hash IS NULL
           RETURNING ${returningCols}`,
          [
            data.claimScanId,
            data.sourceRefHash,
            data.source,
            data.hasExplicitEngine,
            data.ocrEngine,
            data.verifiedByUser,
            data.restaurantName,
            data.restaurantNameNorm,
            data.venueCity,
            data.venueCityNorm,
            data.venueAddress,
            data.receiptDate,
            data.receiptTime,
            data.currency,
            data.language,
            data.items.length,
            data.subtotalMinor,
            data.serviceMinor,
            data.taxMinor,
            data.discountMinor,
            data.extraMinor,
            data.tipPercent,
            data.totalMinor,
            data.seats,
          ]
        );
        if (claimed.rows[0]) assignMeta(claimed.rows[0]);
      }

      if (!receiptId && data.sourceRefHash) {
        const upserted = await client.query(
          `INSERT INTO public_receipts (
             source_ref_hash, source, ocr_engine, verified_by_user,
             restaurant_name, restaurant_name_norm, venue_city, venue_city_norm, venue_address,
             receipt_date, receipt_time, currency, language,
             items_count, subtotal_minor, service_minor, tax_minor, discount_minor,
             extra_minor, tip_percent, total_minor, seats
           ) VALUES (
             $1, $2, $3, $4,
             $5, $6, $7, $8, $9,
             $10::date, $11, $12, $13,
             $14, $15::bigint, $16::bigint, $17::bigint, $18::bigint,
             $19::bigint, $20::numeric, $21::bigint, $22
           )
           ON CONFLICT (source_ref_hash) DO UPDATE SET
             source = EXCLUDED.source,
             ocr_engine = CASE WHEN $23 THEN EXCLUDED.ocr_engine ELSE public_receipts.ocr_engine END,
             verified_by_user = EXCLUDED.verified_by_user,
             restaurant_name = COALESCE(EXCLUDED.restaurant_name, public_receipts.restaurant_name),
             restaurant_name_norm = COALESCE(EXCLUDED.restaurant_name_norm, public_receipts.restaurant_name_norm),
             venue_city = COALESCE(EXCLUDED.venue_city, public_receipts.venue_city),
             venue_city_norm = COALESCE(EXCLUDED.venue_city_norm, public_receipts.venue_city_norm),
             venue_address = COALESCE(EXCLUDED.venue_address, public_receipts.venue_address),
             receipt_date = COALESCE(EXCLUDED.receipt_date, public_receipts.receipt_date),
             receipt_time = COALESCE(EXCLUDED.receipt_time, public_receipts.receipt_time),
             currency = EXCLUDED.currency,
             language = COALESCE(EXCLUDED.language, public_receipts.language),
             items_count = EXCLUDED.items_count,
             subtotal_minor = EXCLUDED.subtotal_minor,
             extra_minor = EXCLUDED.extra_minor,
             tip_percent = EXCLUDED.tip_percent,
             total_minor = EXCLUDED.total_minor,
             seats = COALESCE(EXCLUDED.seats, public_receipts.seats),
             updated_at = NOW()
           RETURNING ${returningCols}`,
          [
            data.sourceRefHash,
            data.source,
            data.ocrEngine,
            data.verifiedByUser,
            data.restaurantName,
            data.restaurantNameNorm,
            data.venueCity,
            data.venueCityNorm,
            data.venueAddress,
            data.receiptDate,
            data.receiptTime,
            data.currency,
            data.language,
            data.items.length,
            data.subtotalMinor,
            data.serviceMinor,
            data.taxMinor,
            data.discountMinor,
            data.extraMinor,
            data.tipPercent,
            data.totalMinor,
            data.seats,
            data.hasExplicitEngine,
          ]
        );
        assignMeta(upserted.rows[0]!);
      }

      if (!receiptId) {
        const inserted = await client.query(
          `INSERT INTO public_receipts (
             source_ref_hash, source, ocr_engine, verified_by_user,
             restaurant_name, restaurant_name_norm, venue_city, venue_city_norm, venue_address,
             receipt_date, receipt_time, currency, language,
             items_count, subtotal_minor, service_minor, tax_minor, discount_minor,
             extra_minor, tip_percent, total_minor, seats
           ) VALUES (
             NULL, $1, $2, $3,
             $4, $5, $6, $7, $8,
             $9::date, $10, $11, $12,
             $13, $14::bigint, $15::bigint, $16::bigint, $17::bigint,
             $18::bigint, $19::numeric, $20::bigint, $21
           )
           RETURNING ${returningCols}`,
          [
            data.source,
            data.ocrEngine,
            data.verifiedByUser,
            data.restaurantName,
            data.restaurantNameNorm,
            data.venueCity,
            data.venueCityNorm,
            data.venueAddress,
            data.receiptDate,
            data.receiptTime,
            data.currency,
            data.language,
            data.items.length,
            data.subtotalMinor,
            data.serviceMinor,
            data.taxMinor,
            data.discountMinor,
            data.extraMinor,
            data.tipPercent,
            data.totalMinor,
            data.seats,
          ]
        );
        assignMeta(inserted.rows[0]!);
      }

      await client.query(`DELETE FROM public_receipt_items WHERE receipt_id = $1::uuid`, [receiptId]);
      for (const item of data.items) {
        await client.query(
          `INSERT INTO public_receipt_items (
             receipt_id, restaurant_name, restaurant_name_norm, venue_city, venue_city_norm,
             receipt_date, item_name, item_name_norm, category,
             quantity, unit_price_minor, line_total_minor, currency
           ) VALUES (
             $1::uuid, $2, $3, $4, $5,
             $6::date, $7, $8, $9::item_category,
             $10, $11::bigint, $12::bigint, $13
           )`,
          [
            receiptId,
            resolvedRestaurant,
            resolvedRestaurantNorm,
            resolvedCity,
            resolvedCityNorm,
            resolvedDate,
            item.item_name,
            item.item_name_norm,
            item.category,
            item.quantity,
            item.unit_price_minor,
            item.line_total_minor,
            item.currency,
          ]
        );
      }

      await client.query("COMMIT");
      return receiptId!;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  private writeInMemory(data: WritePayload): string {
    const now = new Date().toISOString();
    let existing: PublicReceiptRecord | undefined;

    if (data.claimScanId && data.sourceRefHash) {
      const candidate = this.memory.get(data.claimScanId);
      if (candidate && candidate.source_ref_hash === null) {
        existing = candidate;
      }
    }
    if (!existing && data.sourceRefHash) {
      for (const rec of this.memory.values()) {
        if (rec.source_ref_hash === data.sourceRefHash) {
          existing = rec;
          break;
        }
      }
    }

    const id = existing?.id ?? randomUUID();
    const record: PublicReceiptRecord = {
      id,
      source_ref_hash: data.sourceRefHash,
      source: data.source,
      ocr_engine: data.hasExplicitEngine ? data.ocrEngine : (existing?.ocr_engine ?? data.ocrEngine),
      verified_by_user: data.verifiedByUser,
      restaurant_name: data.restaurantName ?? existing?.restaurant_name ?? null,
      restaurant_name_norm: data.restaurantNameNorm ?? existing?.restaurant_name_norm ?? null,
      venue_city: data.venueCity ?? existing?.venue_city ?? null,
      venue_city_norm: data.venueCityNorm ?? existing?.venue_city_norm ?? null,
      venue_address: data.venueAddress ?? existing?.venue_address ?? null,
      receipt_date: data.receiptDate ?? existing?.receipt_date ?? null,
      receipt_time: data.receiptTime ?? existing?.receipt_time ?? null,
      currency: data.currency,
      language: data.language ?? existing?.language ?? null,
      items_count: data.items.length,
      subtotal_minor: data.subtotalMinor,
      service_minor: data.serviceMinor || existing?.service_minor || 0,
      tax_minor: data.taxMinor || existing?.tax_minor || 0,
      discount_minor: data.discountMinor || existing?.discount_minor || 0,
      extra_minor: data.extraMinor,
      tip_percent: data.tipPercent,
      total_minor: data.totalMinor,
      seats: data.seats ?? existing?.seats ?? null,
      created_at: existing?.created_at ?? now,
      updated_at: now,
      items: data.items.map((i) => ({ ...i })),
    };
    this.memory.set(id, record);
    return id;
  }

  private queryInMemory(f: {
    restaurantNorm: string | null;
    cityNorm: string | null;
    dishNorm: string | null;
    category: DbItemCategory | null;
    currency: string | null;
    fromDate: string | null;
    toDate: string | null;
    verifiedOnly: boolean;
    limit: number;
  }): DishPriceSummary[] {
    interface Acc {
      restaurant_name: string | null;
      venue_city: string | null;
      item_name: string;
      category: DbItemCategory;
      currency: string;
      prices: number[];
      last_receipt_date: string | null;
    }
    const groups = new Map<string, Acc>();
    for (const r of this.memory.values()) {
      if (f.verifiedOnly && !r.verified_by_user) continue;
      if (f.restaurantNorm && !(r.restaurant_name_norm ?? "").includes(f.restaurantNorm)) continue;
      if (f.cityNorm && !(r.venue_city_norm ?? "").includes(f.cityNorm)) continue;
      if (f.fromDate && (!r.receipt_date || r.receipt_date < f.fromDate)) continue;
      if (f.toDate && (!r.receipt_date || r.receipt_date > f.toDate)) continue;
      for (const item of r.items) {
        if (f.dishNorm && !item.item_name_norm.includes(f.dishNorm)) continue;
        if (f.category && item.category !== f.category) continue;
        if (f.currency && item.currency !== f.currency) continue;
        const key = JSON.stringify([
          r.restaurant_name_norm,
          r.venue_city_norm,
          item.item_name_norm,
          item.category,
          item.currency,
        ]);
        const acc = groups.get(key) ?? {
          restaurant_name: r.restaurant_name,
          venue_city: r.venue_city,
          item_name: item.item_name,
          category: item.category,
          currency: item.currency,
          prices: [],
          last_receipt_date: r.receipt_date,
        };
        if (r.restaurant_name && (!acc.restaurant_name || r.restaurant_name > acc.restaurant_name)) {
          acc.restaurant_name = r.restaurant_name;
        }
        if (r.venue_city && (!acc.venue_city || r.venue_city > acc.venue_city)) {
          acc.venue_city = r.venue_city;
        }
        if (item.item_name > acc.item_name) acc.item_name = item.item_name;
        if (r.receipt_date && (!acc.last_receipt_date || r.receipt_date > acc.last_receipt_date)) {
          acc.last_receipt_date = r.receipt_date;
        }
        acc.prices.push(item.unit_price_minor);
        groups.set(key, acc);
      }
    }
    return [...groups.values()]
      .map((g) => ({
        restaurant_name: g.restaurant_name,
        venue_city: g.venue_city,
        item_name: g.item_name,
        category: g.category,
        currency: g.currency,
        samples: g.prices.length,
        avg_unit_price_minor: Math.round(g.prices.reduce((a, b) => a + b, 0) / g.prices.length),
        min_unit_price_minor: Math.min(...g.prices),
        max_unit_price_minor: Math.max(...g.prices),
        last_receipt_date: g.last_receipt_date,
      }))
      .sort(
        (a, b) =>
          b.samples - a.samples ||
          (b.last_receipt_date ?? "").localeCompare(a.last_receipt_date ?? "") ||
          a.item_name.localeCompare(b.item_name)
      )
      .slice(0, f.limit);
  }
}
