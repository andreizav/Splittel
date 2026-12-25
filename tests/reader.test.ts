import sharp from "sharp";
import { describe, expect, it } from "vitest";
import type { RecognizedLine } from "../src/domain/receiptParser.js";
import { GeminiBudget } from "../src/reader/budget.js";
import { GEMINI_MODELS, GeminiReader } from "../src/reader/gemini.js";
import { receiptFromLines } from "../src/reader/lines.js";
import { preparePhoto } from "../src/reader/photo.js";
import { receiptFromAnswer, settle } from "../src/reader/receipt.js";

const line = (text: string, sure = 92): RecognizedLine => ({ text, sure });
const answer = (total: number) =>
  JSON.stringify({ title: "Bar", currency: "usd", items: [{ name: "Beer", qty: 3, price: 8 }], service: 0, tax: 0, discount: 0, total });

describe("The limit of paid requests", () => {
  it("stops at the limit of an address, of a day and of a month", async () => {
    const take = async (perDay: number, perMonth: number, perAddress: number) => {
      const budget = new GeminiBudget({ perDay, perMonth, perAddress }, undefined, true);
      let allowed = 0;
      for (const address of ["a", "a", "a", "b", "b", "b"]) if (await budget.take(address)) allowed++;
      return allowed;
    };
    expect(await take(100, 100, 2)).toBe(4);
    expect(await take(3, 100, 100)).toBe(3);
    expect(await take(100, 2, 100)).toBe(2);
    expect(await take(0, 100, 100)).toBe(0);
  });

  it("sends nothing when requests cannot be counted", async () => {
    const limits = { perDay: 9, perMonth: 9, perAddress: 9 };
    expect(await new GeminiBudget(limits, undefined, false).take("a")).toBe(false);
    const broken = { query: () => Promise.reject(new Error("no database")) } as never;
    expect(await new GeminiBudget(limits, broken, true).take("a")).toBe(false);
  });

  it("asks before every request and never sends more than two for a photo", async () => {
    const sent: string[] = [];
    let status = 503;
    const fetchImpl = (async (url: string) => {
      sent.push(url);
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "{}" }] } }] }), { status });
    }) as unknown as typeof fetch;
    let asked = 0;
    const photo = Buffer.from("x");
    const refused = new GeminiReader("key", async () => false, fetchImpl);
    expect(await refused.read(photo, "a")).toBeUndefined();
    expect(await new GeminiReader("", async () => true, fetchImpl).read(photo, "a")).toBeUndefined();
    expect(sent).toHaveLength(0);
    const reader = new GeminiReader("key", async () => Boolean(++asked), fetchImpl);
    expect(await reader.read(photo, "a")).toBeUndefined();
    expect([sent.length, asked]).toEqual([GEMINI_MODELS.length, GEMINI_MODELS.length]);
    status = 200;
    expect(await reader.read(photo, "a")).toBe("{}");
    status = 429;
    await reader.read(photo, "a");
    const before = sent.length;
    expect(await reader.read(photo, "a")).toBeUndefined();
    expect(sent).toHaveLength(before);
    expect(sent.join()).not.toContain("key=");
  });
});

describe("The bill made from the answer of Gemini", () => {
  it("settles service, tax and discount with the printed total", () => {
    expect(settle(100, { service: 12, tax: 18, discount: 0 }, 112)).toEqual({ added: 12, taken: 0 });
    expect(settle(100, { service: 0, tax: 8.5, discount: 10 }, 98.5)).toEqual({ added: 8.5, taken: 10 });
    expect(settle(100, { service: 12, tax: 0, discount: 0 }, 0)).toEqual({ added: 12, taken: 0 });
    expect(settle(100, { service: 12, tax: 0, discount: 0 }, 150)).toEqual({ added: 12, taken: 0 });
  });

  it("counts a unit price as a whole line only when the total says so", () => {
    expect(receiptFromAnswer(answer(24), "ILS")).toMatchObject({ detectedCurrency: "USD", items: [{ line_total: 24, price: 8 }] });
    expect(receiptFromAnswer(answer(8), "ILS")!.items[0]).toMatchObject({ line_total: 8 });
  });

  it("does not trust a broken answer", () => {
    expect(receiptFromAnswer("no JSON", "ILS")).toBeUndefined();
    expect(receiptFromAnswer('{"items":[]}', "ILS")).toBeUndefined();
  });
});

describe("A receipt read without the model", () => {
  it("finds dishes, quantities, service and the total in recognized lines", () => {
    const lines = ["בורגר בר", "12/12/2026 21:40", "המבורגר 220 גרם 2 136.00", "2 Beer Heineken 58.00 ₪", "שירות 12% 23.28", 'סה"כ לתשלום 217.28', "אשראי 217.28"];
    expect(receiptFromLines(lines.map((l) => line(l)), "USD")).toMatchObject({
      title: "בורגר בר",
      detectedCurrency: "ILS",
      items: [
        { item_name: "המבורגר 220 גרם", quantity: 2, line_total: 136 },
        { item_name: "Beer Heineken", quantity: 2, line_total: 58 },
      ],
      serviceCharge: 23.28,
      total: 217.28,
    });
  });

  it("finds nothing where there is no receipt", () => {
    expect(receiptFromLines([line("Hello"), line("12:40")], "ILS")).toBeUndefined();
  });
});

it("cuts the receipt out of the photo", async () => {
  const paper = await sharp({ create: { width: 300, height: 700, channels: 3, background: "#f4f4f0" } }).png().toBuffer();
  const photo = await sharp({ create: { width: 1000, height: 1000, channels: 3, background: "#3a2c20" } })
    .composite([{ input: paper, left: 350, top: 150 }])
    .jpeg()
    .toBuffer();
  const { width, height } = await sharp(await preparePhoto(photo)).metadata();
  expect(height! / width!).toBeGreaterThan(2);
  await expect(preparePhoto(Buffer.from("not a photo"))).rejects.toThrow();
});
