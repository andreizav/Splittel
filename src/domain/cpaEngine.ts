import type pg from "pg";
import {
  classifyReceiptItemCategory,
  normalizeGeoPoint,
  type DbItemCategory,
} from "./anonymizer.js";
import { foodPriceTracker } from "./foodPriceTracker.js";
import type { BillMatrixItem, ContextualRecommendation } from "./types.js";

/**
 * Compares the dishes of a bill with real prices nearby: receipts within 1 km from PostGIS first,
 * the crowdsourced index second. No partners, promo codes or invented discounts.
 */

export const DEFAULT_RADIUS_METERS = 1000;

export interface PostGisRadiusQueryInput {
  lat: number;
  lng: number;
  currency: string;
  categories?: DbItemCategory[];
  radiusMeters?: number;
  excludeRestaurantName?: string;
}

export interface FormattedSqlQuery {
  text: string;
  values: unknown[];
}

export interface NearbyRestaurantBenchmark {
  restaurant_name: string;
  category: DbItemCategory;
  sample_count: number;
  avg_price_cents: number;
  min_price_cents: number;
  distance_meters: number;
}

/**
 * Formats a parameterized PostGIS spatial radius query (`ST_DWithin` in meters on `geography`, SRID 4326).
 * Note: PostGIS `ST_MakePoint(longitude, latitude)` takes `lng` as X ($1) and `lat` as Y ($2).
 */
export function formatPostGisRadiusQuery(
  input: PostGisRadiusQueryInput
): FormattedSqlQuery {
  const point = normalizeGeoPoint({ lat: input.lat, lng: input.lng });
  if (!point) {
    throw new Error(
      `Invalid geographic coordinates for PostGIS query: lat=${input.lat}, lng=${input.lng}`
    );
  }

  const radius =
    typeof input.radiusMeters === "number" && input.radiusMeters > 0
      ? Math.min(Math.round(input.radiusMeters), 50_000)
      : DEFAULT_RADIUS_METERS;

  const currency = (input.currency || "RUB").trim().toUpperCase();
  const categories: DbItemCategory[] =
    input.categories && input.categories.length > 0
      ? input.categories
      : ["mains", "drinks", "desserts", "starters", "other"];

  const values: unknown[] = [point.lng, point.lat, currency, categories, radius];
  let excludeClause = "";

  if (input.excludeRestaurantName && input.excludeRestaurantName.trim()) {
    values.push(input.excludeRestaurantName.trim());
    excludeClause = `AND (restaurant_name IS NULL OR LOWER(restaurant_name) <> LOWER($${values.length}))`;
  }

  const text = `
SELECT
  COALESCE(restaurant_name, 'Соседнее заведение') AS restaurant_name,
  category::text AS category,
  COUNT(*)::int AS sample_count,
  ROUND(AVG(price_cents))::bigint AS avg_price_cents,
  MIN(price_cents)::bigint AS min_price_cents,
  ROUND(
    MIN(
      ST_Distance(
        location::geography,
        ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography
      )
    )
  )::int AS distance_meters
FROM receipt_items
WHERE currency = $3
  AND category = ANY($4::item_category[])
  AND location IS NOT NULL
  AND ST_DWithin(
    location::geography,
    ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography,
    $5
  )
  ${excludeClause}
GROUP BY COALESCE(restaurant_name, 'Соседнее заведение'), category
ORDER BY avg_price_cents ASC, distance_meters ASC
LIMIT 10;
`.trim();

  return { text, values };
}

/**
 * Executes the PostGIS 1000m radius query when a live PostgreSQL + PostGIS pool is available.
 */
export async function queryNearbyBenchmarksPostGis(
  pool: pg.Pool | undefined,
  postgisAvailable: boolean,
  input: PostGisRadiusQueryInput
): Promise<NearbyRestaurantBenchmark[]> {
  if (!pool || !postgisAvailable) {
    return [];
  }
  const query = formatPostGisRadiusQuery(input);
  try {
    const res = await pool.query<{
      restaurant_name: string;
      category: DbItemCategory;
      sample_count: number;
      avg_price_cents: string | number;
      min_price_cents: string | number;
      distance_meters: number;
    }>(query.text, query.values);

    return res.rows.map((r) => ({
      restaurant_name: r.restaurant_name,
      category: r.category,
      sample_count: Number(r.sample_count),
      avg_price_cents: Number(r.avg_price_cents),
      min_price_cents: Number(r.min_price_cents),
      distance_meters: Number(r.distance_meters),
    }));
  } catch {
    return [];
  }
}

export function getCurrencyDisplaySymbol(code: string): string {
  switch ((code || "RUB").toUpperCase()) {
    case "ILS":
      return "₪";
    case "RUB":
      return "₽";
    case "USD":
      return "$";
    case "EUR":
      return "€";
    case "THB":
      return "฿";
    case "TRY":
      return "₺";
    case "AED":
      return "AED";
    case "KZT":
      return "₸";
    case "GEL":
      return "₾";
    case "GBP":
      return "£";
    default:
      return code.toUpperCase();
  }
}

export function formatCpaMoney(amount: number, currency: string): string {
  const sym = getCurrencyDisplaySymbol(currency);
  const rounded = Math.round(amount);
  const formatted = rounded.toLocaleString("ru-RU", {
    maximumFractionDigits: 0,
  });
  if (sym === "$" || sym === "€" || sym === "£") {
    return `${sym}${formatted}`;
  }
  return `${formatted} ${sym}`;
}

/** Returns `null` when there is no cheaper place in the data. */
export function generateCpaRecommendation(params: {
  title?: string;
  currency: string;
  items: BillMatrixItem[];
  nearbyBenchmarks?: NearbyRestaurantBenchmark[];
}): ContextualRecommendation | null {
  const { items, nearbyBenchmarks = [] } = params;
  const currency = (params.currency || "RUB").trim().toUpperCase();
  const here = (params.title ?? "").trim().toLowerCase();
  if (items.length === 0) return null;
  const average = items.reduce((sum, item) => sum + item.price, 0) / items.length;

  const nearby = nearbyBenchmarks
    .filter((b) => b.avg_price_cents > 0)
    .map((b) => ({
      name: b.restaurant_name,
      price: b.avg_price_cents / 100,
      distance: b.distance_meters as number | undefined,
    }));
  const crowd = foodPriceTracker
    .getRecords({ currency })
    .filter((r) => r.items.length > 0 && r.restaurant_name)
    .map((r) => ({
      name: r.restaurant_name!,
      price: r.items.reduce((sum, i) => sum + i.price, 0) / r.items.length,
      distance: undefined,
    }));

  const cheaper = (places: typeof nearby) =>
    places
      .filter(
        (p) =>
          p.price > 0 &&
          p.price < average &&
          p.name !== "Anonymous Restaurant" &&
          p.name.trim().toLowerCase() !== here
      )
      .sort((a, b) => a.price - b.price)[0];
  const place = cheaper(nearby) ?? cheaper(crowd);
  const percent = place ? Math.round(((average - place.price) / average) * 100) : 0;
  if (!place || percent < 5) return null;

  const distance = place.distance ? ` (${place.distance} м)` : "";
  return {
    type: "price_comparison",
    headline: "Сравнение цен по чекам",
    message: `В «${place.name}»${distance} блюдо в среднем стоит ${formatCpaMoney(place.price, currency)}, здесь ${formatCpaMoney(average, currency)}: на ${percent}% дешевле.`,
    place_name: place.name,
    ...(place.distance ? { distance_meters: place.distance } : {}),
    average_dish_price: Number(place.price.toFixed(2)),
    savings_percent: percent,
  };
}

/**
 * Extracts unique `DbItemCategory` values from bill matrix items for PostGIS radius queries.
 */
export function extractCategoriesFromItems(
  items: Array<{ item_name: string }>
): DbItemCategory[] {
  const set = new Set<DbItemCategory>();
  for (const item of items) {
    set.add(classifyReceiptItemCategory(item.item_name));
  }
  return Array.from(set);
}

