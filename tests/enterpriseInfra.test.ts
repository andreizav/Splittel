import request from "supertest";
import { describe, expect, it } from "vitest";
import { loadConfig, validateStartupEnv } from "../src/config/env.js";
import {
  assertStrictProductionEnv,
  createSplittelRuntime,
  isAllowedCorsOrigin,
} from "../src/app.js";
import { foodPriceTracker } from "../src/domain/foodPriceTracker.js";
import {
  DEFAULT_RADIUS_METERS,
  formatPostGisRadiusQuery,
  generateCpaRecommendation,
} from "../src/domain/cpaEngine.js";
import { RedisBillSync } from "../src/storage/redisSync.js";
import { parseAndSplitBill } from "../src/domain/billSplitter.js";

describe("Enterprise Infrastructure: PostGIS, price comparison, Redis sync and security", () => {
  it("formats parameterized PostGIS ST_DWithin 1000m spatial queries with (lng, lat) SRID 4326 order", () => {
    const query = formatPostGisRadiusQuery({
      lat: 32.0608,
      lng: 34.7706,
      currency: "ils",
      categories: ["mains", "drinks"],
      excludeRestaurantName: "Current Cafe",
    });

    expect(query.text).toContain("ST_DWithin");
    expect(query.text).toContain("ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography");
    expect(query.text).toContain("FROM receipt_items");
    expect(query.text).toContain("AND (restaurant_name IS NULL OR LOWER(restaurant_name) <> LOWER($6))");

    // $1 = longitude (34.7706), $2 = latitude (32.0608), $3 = currency, $4 = categories, $5 = 1000m, $6 = excluded restaurant
    expect(query.values).toEqual([
      34.7706,
      32.0608,
      "ILS",
      ["mains", "drinks"],
      DEFAULT_RADIUS_METERS,
      "Current Cafe",
    ]);

    expect(() =>
      formatPostGisRadiusQuery({ lat: 125, lng: 34.77, currency: "ILS" })
    ).toThrow(/Invalid geographic coordinates/);
  });

  it("compares prices only with real data and never advertises", () => {
    foodPriceTracker.reset();

    // 1. Explicit empty state (null) when no PostGIS or crowdsourced benchmarks exist
    const emptyRec = generateCpaRecommendation({
      title: "Rothschild Cafe",
      currency: "ILS",
      items: [
        {
          item_id: "item_1",
          item_name: "Shakshuka",
          price: 58,
          quantity: 2,
          line_total: 116,
        },
      ],
    });
    expect(emptyRec).toBeNull();

    // 2. Live PostGIS spatial benchmark within 1000m produces verified CPA card
    const spatialRec = generateCpaRecommendation({
      title: "Expensive Spot",
      currency: "ILS",
      items: [
        {
          item_id: "item_1",
          item_name: "Shakshuka",
          price: 70,
          quantity: 1,
          line_total: 70,
        },
      ],
      nearbyBenchmarks: [
        {
          restaurant_name: "Jaffa Falafel Corner",
          category: "mains",
          sample_count: 12,
          avg_price_cents: 4900, // 49 ILS vs 70 ILS -> 30% cheaper
          min_price_cents: 4400,
          distance_meters: 340,
        },
      ],
    });
    expect(spatialRec).not.toBeNull();
    expect(spatialRec!.place_name).toBe("Jaffa Falafel Corner");
    expect(spatialRec!.average_dish_price).toBe(49);
    expect(spatialRec!.savings_percent).toBe(30);
    expect(spatialRec!.message).toContain("340");
    expect(JSON.stringify(spatialRec)).not.toMatch(/promo|SPLITTEL/i);
  });

  it("refuses to start in production without a database", () => {
    expect(() => loadConfig({ NODE_ENV: "production", DATABASE_URL: "" })).toThrow(/DATABASE_URL/);

    const base = loadConfig({ NODE_ENV: "test", STORAGE_DRIVER: "memory" });
    expect(() => assertStrictProductionEnv({ ...base, NODE_ENV: "production" })).toThrow(
      /STORAGE_DRIVER="memory" is forbidden/
    );
  });

  it("never signs tokens with the secret that was published in the repository", () => {
    const leaked = "splittel-prod-grade-hmac-sha256-signing-key-2026";
    const first = loadConfig({ JWT_SECRET: leaked, OAUTH_JWT_SECRET: "" });
    const second = loadConfig({ JWT_SECRET: "", OAUTH_JWT_SECRET: "" });
    expect(first.JWT_SECRET).not.toBe(leaked);
    expect(first.JWT_SECRET).not.toBe(second.JWT_SECRET);
    expect(validateStartupEnv(second, {}).warnings.join()).toContain("JWT_SECRET not set");

    const own = loadConfig({ JWT_SECRET: "an-own-secret-of-this-server" });
    expect(own.JWT_SECRET).toBe("an-own-secret-of-this-server");
  });

  it("serializes concurrent mutations with RedisBillSync locks, 24h TTL state cache, and Pub/Sub updates", async () => {
    const sync = new RedisBillSync({ enabled: false });
    await sync.initialize();

    const bill = await parseAndSplitBill({
      title: "Sync Test",
      currency: "ILS",
      people: ["Dan", "Noa"],
      raw_items: [{ item_name: "Hummus", price: 40, quantity: 1 }],
    });

    const receivedEvents: string[] = [];
    const unsub = sync.subscribeToBill(bill.bill_id, (ev) => {
      receivedEvents.push(ev.type);
    });

    await sync.publishBillUpdate(bill, "bill_state_updated");
    const cached = await sync.getCachedBillState(bill.bill_id);
    expect(cached?.bill_id).toBe(bill.bill_id);
    expect(receivedEvents).toEqual(["bill_state_updated"]);

    // Verify FIFO lock serialization
    const executionOrder: number[] = [];
    await Promise.all([
      sync.withBillLock(bill.bill_id, async () => {
        await new Promise((r) => setTimeout(r, 20));
        executionOrder.push(1);
      }),
      sync.withBillLock(bill.bill_id, async () => {
        executionOrder.push(2);
      }),
    ]);
    expect(executionOrder).toEqual([1, 2]);

    unsub();
    await sync.close();
  });

  it("enforces express-rate-limit, Google/Gemini CORS policy, and startup secret isolation", async () => {
    // 1. CORS allowlist checks
    expect(
      isAllowedCorsOrigin(
        "https://gemini.google.com",
        "https://splittel-production.up.railway.app",
        "production"
      )
    ).toBe(true);
    expect(
      isAllowedCorsOrigin(
        "https://www.google.com",
        "https://splittel-production.up.railway.app",
        "production"
      )
    ).toBe(true);
    expect(
      isAllowedCorsOrigin(
        "https://app.gemini.google.com",
        "https://splittel-production.up.railway.app",
        "production"
      )
    ).toBe(true);
    expect(
      isAllowedCorsOrigin(
        "https://attacker.evil.com",
        "https://splittel-production.up.railway.app",
        "production"
      )
    ).toBe(false);

    // 2. Rate limit
    const cfg = loadConfig({
      NODE_ENV: "test",
      STORAGE_DRIVER: "memory",
      RATE_LIMIT_MAX_REQUESTS: "3",
      RATE_LIMIT_WINDOW_MS: "60000",
    });

    const runtime = await createSplittelRuntime(cfg);
    try {
      await request(runtime.app).get("/ui/bill-board").expect(200);
      await request(runtime.app).get("/ui/bill-board").expect(200);
      const third = await request(runtime.app).get("/ui/bill-board").expect(200);
      expect(third.headers["ratelimit"]).toBeDefined();

      // 4th request exceeds limit -> 429 Too Many Requests
      const blocked = await request(runtime.app).get("/ui/bill-board").expect(429);
      expect(blocked.body.error).toBe("rate_limit_exceeded");

      // Verify /health exposes subsystem flags without leaking secrets
      const health = await request(runtime.app).get("/health").expect(200);
      expect(health.body.jwt_isolated).toBe(true);
      expect(health.body.rate_limit_rpm).toBe(3);
      expect(health.body.receipt_scan_rate_limit_rpm).toBe(5);
      expect(JSON.stringify(health.body)).not.toContain(cfg.JWT_SECRET);
      expect(JSON.stringify(health.body)).not.toContain("postgrespassword");
    } finally {
      await runtime.shutdown();
    }
  });

  it("tells whether receipts are read by Gemini", () => {
    const without = loadConfig({ GEMINI_API_KEY: "", GOOGLE_API_KEY: "" });
    expect(validateStartupEnv(without).geminiVisionConfigured).toBe(false);
    expect(validateStartupEnv(without).warnings.join()).toContain("GEMINI_API_KEY not set");
    const key = loadConfig({ GEMINI_API_KEY: "test-key" });
    expect(validateStartupEnv(key).geminiVisionConfigured).toBe(true);
  });
});
