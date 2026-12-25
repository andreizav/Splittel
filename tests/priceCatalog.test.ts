import { describe, expect, it } from "vitest";
import type { Bill } from "../src/core/bill.js";
import { extractReceiptDateTime, normalizeReceiptDate, normalizeReceiptTime, receiptFromAnswer } from "../src/reader/receipt.js";
import { PriceCatalog } from "../src/store/priceCatalog.js";

const sampleBill = (overrides: Partial<Bill> = {}): Bill => ({
  id: "bill123456789012",
  rev: 1,
  title: "Cafe Nord",
  currency: "ILS",
  items: [
    { id: "1", name: "Shakshuka", qty: 1, price: 6200, claims: [] },
    { id: "2", name: "Goldstar Beer", qty: 2, price: 5800, claims: [] },
  ],
  people: ["Dmitry", "Noa"],
  seats: 2,
  tipPercent: 10,
  extra: 0,
  splitRest: false,
  createdAt: "2026-12-25T18:00:00.000Z",
  lang: "en",
  ...overrides,
});

describe("Public receipt metadata extraction", () => {
  it("parses valid dates and times and rejects invalid ones", () => {
    expect(normalizeReceiptDate("2026-12-25")).toBe("2026-12-25");
    expect(normalizeReceiptDate("25/12/2026")).toBe("2026-12-25");
    expect(normalizeReceiptDate("5.1.26")).toBe("2026-01-05");
    expect(normalizeReceiptDate("2026-02-31")).toBeUndefined();
    expect(normalizeReceiptDate("1999-01-01")).toBeUndefined();

    expect(normalizeReceiptTime("9:05")).toBe("09:05");
    expect(normalizeReceiptTime("21:40:15")).toBe("21:40");
    expect(normalizeReceiptTime("24:10")).toBeUndefined();

    expect(extractReceiptDateTime("Cafe\n25/12/2026 21:40\nTotal 120.00")).toEqual({
      receiptDate: "2026-12-25",
      receiptTime: "21:40",
    });
  });

  it("extracts optional date, time, city and sanitized address from Gemini answers", () => {
    const raw = JSON.stringify({
      title: "Port Cafe",
      currency: "ILS",
      date: "2026-12-20",
      time: "19:30",
      city: "Tel Aviv",
      address: "Dizengoff 100 tel 052-123-4567",
      items: [{ name: "Hummus", qty: 1, price: 42 }],
      service: 0,
      tax: 0,
      discount: 0,
      total: 42,
    });
    const parsed = receiptFromAnswer(raw, "USD");
    expect(parsed).toMatchObject({
      title: "Port Cafe",
      receiptDate: "2026-12-20",
      receiptTime: "19:30",
      venueCity: "Tel Aviv",
      venueAddress: "Dizengoff 100 tel",
      detectedCurrency: "ILS",
      ocrEngine: "gemini",
    });
  });
});

describe("Public restaurant price catalog", () => {
  it("upgrades a scan row in place when the bill is created and preserves metadata on edits", async () => {
    const catalog = new PriceCatalog(undefined);
    const scanId = await catalog.recordScan(
      {
        title: "Cafe Nord",
        rawText: "",
        items: [
          { item_name: "Shakshuka", quantity: 1, price: 60, line_total: 60 },
          { item_name: "Goldstar Beer", quantity: 2, price: 29, line_total: 58 },
        ],
        taxAmount: 0,
        serviceCharge: 0,
        discount: 0,
        total: 118,
        detectedCurrency: "ILS",
        ocrEngine: "gemini",
        receiptDate: "2026-12-24",
        receiptTime: "20:15",
        venueCity: "Tel Aviv",
        venueAddress: "Rothschild 12",
      },
      "ILS"
    );
    expect(scanId).toBeDefined();

    await catalog.recordBill(sampleBill(), { scanId, ocrEngine: "gemini" });
    let rows = await catalog.listReceipts();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: scanId,
      source: "bill",
      verified_by_user: true,
      receipt_date: "2026-12-24",
      receipt_time: "20:15",
      venue_city: "Tel Aviv",
      venue_address: "Rothschild 12",
    });
    expect(rows[0]!.items.find((i) => i.item_name === "Goldstar Beer")?.unit_price_minor).toBe(2900);

    await catalog.recordBill(
      sampleBill({
        items: [
          { id: "1", name: "Shakshuka", qty: 1, price: 6400, claims: [] },
          { id: "2", name: "Goldstar Beer", qty: 2, price: 6000, claims: [] },
        ],
      })
    );
    rows = await catalog.listReceipts();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      receipt_date: "2026-12-24",
      venue_city: "Tel Aviv",
      ocr_engine: "gemini",
    });
    expect(rows[0]!.items.find((i) => i.item_name === "Goldstar Beer")?.unit_price_minor).toBe(3000);
  });

  it("strips personal names, cards, phones, emails and fiscal markers before storing", async () => {
    const catalog = new PriceCatalog(undefined);
    await catalog.recordBill(
      sampleBill({
        id: "piiBill000000001",
        title: "Bistro ИНН 7701234567 *4589",
        people: ["Sergey", "Elena"],
        items: [
          { id: "1", name: "Pasta Carbonara (для Sergey) 052-123-4567 test@example.com", qty: 1, price: 7200, claims: [] },
        ],
      }),
      { venueCity: "Haifa", venueAddress: "Herzl 15 кассир: Анна ח.פ. 512345678" }
    );
    const [row] = await catalog.listReceipts();
    const serialized = JSON.stringify(row);
    expect(serialized).not.toContain("7701234567");
    expect(serialized).not.toContain("4589");
    expect(serialized).not.toContain("Sergey");
    expect(serialized).not.toContain("Elena");
    expect(serialized).not.toContain("052-123-4567");
    expect(serialized).not.toContain("test@example.com");
    expect(serialized).not.toContain("512345678");
    expect(row!.items[0]!.item_name).toBe("Pasta Carbonara");
  });

  it("keeps anonymized records after detaching a deleted private bill", async () => {
    const catalog = new PriceCatalog(undefined);
    await catalog.recordBill(sampleBill({ id: "deletedBill00001" }), { receiptDate: "2026-12-20", venueCity: "Haifa" });
    expect((await catalog.listReceipts())[0]!.source_ref_hash).not.toBeNull();
    await catalog.detachBill("deletedBill00001");
    const [row] = await catalog.listReceipts();
    expect(row!.source_ref_hash).toBeNull();
    expect(row!.restaurant_name).toBe("Cafe Nord");
    expect(row!.items).toHaveLength(2);
  });

  it("aggregates dish prices across restaurants with filters", async () => {
    const catalog = new PriceCatalog(undefined);
    await catalog.recordBill(
      sampleBill({ id: "q1", title: "Cafe Nord", items: [{ id: "1", name: "Goldstar Beer", qty: 2, price: 5600, claims: [] }] }),
      { receiptDate: "2026-12-01", venueCity: "Tel Aviv" }
    );
    await catalog.recordBill(
      sampleBill({ id: "q2", title: "Cafe Nord", items: [{ id: "1", name: "Goldstar Beer", qty: 1, price: 3200, claims: [] }] }),
      { receiptDate: "2026-12-15", venueCity: "Tel Aviv" }
    );
    await catalog.recordBill(
      sampleBill({ id: "q3", title: "Haifa Pub", items: [{ id: "1", name: "Goldstar Beer", qty: 1, price: 2400, claims: [] }] }),
      { receiptDate: "2026-12-18", venueCity: "Haifa" }
    );
    await catalog.recordScan(
      {
        title: "Cafe Nord",
        rawText: "",
        items: [{ item_name: "Goldstar Beer", quantity: 1, price: 99, line_total: 99 }],
        taxAmount: 0,
        detectedCurrency: "ILS",
        ocrEngine: "tesseract",
        receiptDate: "2026-12-19",
        venueCity: "Tel Aviv",
      },
      "ILS"
    );

    const verifiedTlv = await catalog.queryPrices({
      city: "tel aviv",
      dish: "goldstar",
      category: "drinks",
      currency: "ILS",
      verifiedOnly: true,
    });
    expect(verifiedTlv).toEqual([
      {
        restaurant_name: "Cafe Nord",
        venue_city: "Tel Aviv",
        item_name: "Goldstar Beer",
        category: "drinks",
        currency: "ILS",
        samples: 2,
        avg_unit_price_minor: 3000,
        min_unit_price_minor: 2800,
        max_unit_price_minor: 3200,
        last_receipt_date: "2026-12-15",
      },
    ]);

    const decemberLate = await catalog.queryPrices({
      fromDate: "2026-12-16",
      verifiedOnly: true,
    });
    expect(decemberLate.map((d) => d.restaurant_name)).toEqual(["Haifa Pub"]);
  });
});
