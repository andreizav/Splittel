import { generateKeyPairSync, createHash, sign, type KeyObject } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import sharp from "sharp";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createSplittelRuntime, type SplittelRuntime } from "../src/app.js";
import { loadConfig } from "../src/config/env.js";
import type { RecognizedLine } from "../src/domain/receiptParser.js";
import { ReaderDesk, type ModelRequest } from "../src/reader/desk.js";
import { receiptFromLines } from "../src/reader/lines.js";
import { preparePhoto } from "../src/reader/photo.js";
import { hebrewLines, modelRequest, receiptFromAnswer, settle, spell } from "../src/reader/receipt.js";

const ASK: ModelRequest = {
  messages: [],
  response_format: {},
  max_tokens: 10,
  temperature: 0,
  reasoning_effort: "none",
};
const line = (text: string, sure = 92): RecognizedLine => ({ text, sure });

describe("The desk where photos wait for the model at home", () => {
  it("gives a photo to the waiting program and the answer to the phone", async () => {
    const desk = new ReaderDesk();
    expect(desk.online).toBe(false);
    const job = desk.next();
    expect(desk.online).toBe(true);
    const answer = desk.ask(ASK, 1000);
    const { id, request: asked } = (await job)!;
    expect(asked).toBe(ASK);
    expect(desk.finish(id, "{}")).toBe(true);
    expect(await answer).toBe("{}");
    expect(desk.finish(id, "again")).toBe(false);
  });

  it("does not make the phone wait for a program that is off", async () => {
    expect(await new ReaderDesk().ask(ASK, 60_000)).toBeUndefined();
  });

  it("gives up when the model is slow, the phone cancels or too many photos wait", async () => {
    const desk = new ReaderDesk(5);
    expect(await desk.next()).toBeUndefined();
    const late = new ReaderDesk(5);
    await late.next();
    const slow = late.ask(ASK, 10);
    await late.next();
    expect(await slow).toBeUndefined();
    expect(late.online).toBe(false);
    const left = new ReaderDesk(5, 5);
    await left.next();
    expect(left.online).toBe(true);
    expect(await left.ask(ASK, 60_000)).toBeUndefined();
    const stop = new AbortController();
    const cancelled = desk.ask(ASK, 60_000, stop.signal);
    stop.abort();
    expect(await cancelled).toBeUndefined();
    const waiting = Array.from({ length: 4 }, () => desk.ask(ASK, 60_000));
    expect(await desk.ask(ASK, 60_000)).toBeUndefined();
    desk.close();
    expect(await Promise.all(waiting)).toEqual([undefined, undefined, undefined, undefined]);
    expect(await desk.next()).toBeUndefined();
  });
});

describe("The bill made from the answer of the model", () => {
  it("takes Hebrew letters from sure lines and numbers from the model", () => {
    const lines = [line("פיצה נאפולי"), line("פיצה מרגריטה 1 0 ₪"), line("תוספת גבינת צידר 1 00", 68), line("הנחה -24.50")];
    const receipt = receiptFromAnswer(
      JSON.stringify({
        title: "פיצה אנפאלי",
        currency: "ILS",
        items: [
          "L2 | x1 | 56.00 | הציפ מרגריטה",
          "L9 | x2 | 16.00 | תוספת גבינת צ'דר",
        ],
        service: 24.5,
        tax: 0,
        discount: 0,
        total: 47.5,
      }),
      lines,
      "USD"
    )!;
    expect(receipt).toMatchObject({
      title: "פיצה נאפולי",
      detectedCurrency: "ILS",
      items: [
        { item_name: "פיצה מרגריטה", quantity: 1, line_total: 56 },
        { item_name: "תוספת גבינת צ'דר", quantity: 2, line_total: 16, price: 8 },
      ],
      serviceCharge: 0,
      discount: 24.5,
      total: 47.5,
    });
  });

  it("keeps the numbers that belong to a name", () => {
    expect(spell("x המבורגר", line("המבורגר 220 גרם 2 136.00"))).toBe("המבורגר 220 גרם");
    expect(spell("Fish & chips", line("Fish"))).toBe("Fish & chips");
    expect(spell("מלבי", undefined)).toBe("מלבי");
    // Letters that end a word stand in the middle: the name is turned around.
    expect(spell("םח ףוע טלס", line("סלט עוף חם", 60))).toBe("סלט עוף חם");
  });

  it("settles service, tax and discount with the printed total", () => {
    expect(settle(100, { service: 12, tax: 18, discount: 0 }, 112)).toEqual({ added: 12, taken: 0 });
    expect(settle(100, { service: 0, tax: 8.5, discount: 10 }, 98.5)).toEqual({ added: 8.5, taken: 10 });
    expect(settle(100, { service: 12, tax: 0, discount: 0 }, 0)).toEqual({ added: 12, taken: 0 });
    expect(settle(100, { service: 12, tax: 0, discount: 0 }, 150)).toEqual({ added: 12, taken: 0 });
  });

  it("counts a unit price as a whole line only when the total says so", () => {
    const answer = (total: number) =>
      JSON.stringify({
        title: "Bar",
        currency: "usd",
        items: ["x3 | 8.00 | Beer"],
        service: 0,
        tax: 0,
        discount: 0,
        total,
      });
    expect(receiptFromAnswer(answer(24), [], "ILS")!.items[0]).toMatchObject({ line_total: 24, price: 8 });
    expect(receiptFromAnswer(answer(8), [], "ILS")!.items[0]).toMatchObject({ line_total: 8 });
    expect(receiptFromAnswer(answer(24), [], "ILS")!.detectedCurrency).toBe("USD");
  });

  it("does not trust a broken answer", () => {
    expect(receiptFromAnswer("no JSON", [], "ILS")).toBeUndefined();
    expect(receiptFromAnswer('{"items":[]}', [], "ILS")).toBeUndefined();
  });

  it("shows recognized lines to the model only for Hebrew", () => {
    expect(hebrewLines([line("Борщ со сметаной 2 76"), line("אבגד הוזחטי", 20)])).toEqual([]);
    const lines = hebrewLines([line("סלט ירקות קצוץ 1 38.00")]);
    expect(JSON.stringify(modelRequest(Buffer.from("x"), lines))).toContain("L1: סלט ירקות קצוץ");
    expect(JSON.stringify(modelRequest(Buffer.from("x"), []))).not.toContain("<lines>");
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

describe("The way of a photo: phone, server, program at home and back", () => {
  let runtime: SplittelRuntime;
  let server: http.Server;
  let privateKey: KeyObject;

  beforeAll(async () => {
    const pair = generateKeyPairSync("ed25519");
    privateKey = pair.privateKey;
    runtime = await createSplittelRuntime(
      loadConfig({
        NODE_ENV: "test",
        STORAGE_DRIVER: "memory",
        PUBLIC_BASE_URL: "https://splittel.test",
        READER_PUBLIC_KEY: pair.publicKey.export({ type: "spki", format: "der" }).toString("base64"),
      })
    );
    server = http.createServer(runtime.app);
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  });
  afterAll(async () => {
    await runtime.shutdown();
    server.closeAllConnections();
    server.close();
  });

  const signed = (method: string, path: string, body = "", time = Date.now(), key = privateKey) => {
    const text = [time, method, path, createHash("sha256").update(body).digest("hex")].join("\n");
    return `Reader ${time}.${sign(null, Buffer.from(text), key).toString("base64url")}`;
  };
  const base = () => `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  it("lets nobody else take photos or answer", async () => {
    const stranger = generateKeyPairSync("ed25519").privateKey;
    const path = "/api/reader/next";
    await request(server).get(path).expect(401);
    await request(server).get(path).set("Authorization", signed("GET", path, "", Date.now(), stranger)).expect(401);
    await request(server).get(path).set("Authorization", signed("GET", path, "", Date.now() - 120_000)).expect(401);
    const answer = "/api/reader/jobs/1";
    await request(server)
      .post(answer)
      .set("Authorization", signed("POST", answer, "one"))
      .type("text/plain")
      .send("two")
      .expect(401);
  });

  it("returns what the model has read", async () => {
    const path = "/api/reader/next";
    const next = fetch(base() + path, { headers: { Authorization: signed("GET", path) } });
    await expect.poll(async () => (await request(server).get("/health")).body.receipt_model).toBe("online");
    const photo = await sharp({ create: { width: 400, height: 800, channels: 3, background: "#fff" } }).jpeg().toBuffer();
    const scan = request(server).post("/api/receipts/scan?currency=EUR").type("image/jpeg").send(photo).then((r) => r);
    const job = (await (await next).json()) as { id: string; request: ModelRequest };
    expect(JSON.stringify(job.request)).toContain("data:image/jpeg;base64,");
    const answer = JSON.stringify({
      title: "Bar",
      currency: "EUR",
      items: ["x2 | 9.00 | Beer"],
      service: 1,
      tax: 0,
      discount: 0,
      total: 10,
    });
    const back = `/api/reader/jobs/${job.id}`;
    const send = () =>
      request(server).post(back).set("Authorization", signed("POST", back, answer)).type("text/plain").send(answer);
    await send().expect(204);
    const found = await scan;
    expect(found.status).toBe(200);
    expect(found.body).toEqual({
      title: "Bar",
      currency: "EUR",
      items: [{ name: "Beer", qty: 2, price: 900 }],
      extra: 100,
      total: 1000,
      rough: false,
    });
    await send().expect(410);
  }, 30_000);
});
