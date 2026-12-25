import { createHash } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createSplittelRuntime, type SplittelRuntime } from "../src/app.js";
import { loadConfig } from "../src/config/env.js";
import { computeSplit, type Bill } from "../src/core/bill.js";
import { parseAndSplitBill } from "../src/domain/billSplitter.js";
import { toDraft } from "../src/web/routes.js";

const NEW_BILL = {
  title: "Pier Café",
  currency: "ILS",
  items: [
    { name: "Hummus", qty: 1, price: 4200 },
    { name: "Beer", qty: 3, price: 8700 },
  ],
  seats: 3,
  tipPercent: 10,
  extra: 0,
  splitRest: false,
  author: "Anna",
  lang: "he",
};

describe("The site and the app: pages, shared bills, live changes", () => {
  let runtime: SplittelRuntime;
  let server: http.Server;
  let base: string;

  beforeAll(async () => {
    const config = loadConfig({
      NODE_ENV: "test",
      STORAGE_DRIVER: "memory",
      GEMINI_API_KEY: "",
      PUBLIC_BASE_URL: "https://splittel.test",
      OAUTH_ISSUER_URL: "https://splittel.test",
      OAUTH_AUDIENCE: "https://splittel.test/mcp",
      RATE_LIMIT_MAX_REQUESTS: "1000",
    });
    runtime = await createSplittelRuntime(config);
    server = http.createServer(runtime.app);
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    server.closeAllConnections();
    server.close();
    await runtime.shutdown();
  });

  const create = async (more: object = {}) =>
    (await request(server).post("/api/bills").send({ ...NEW_BILL, ...more }).expect(201)).body as {
      bill: Bill;
      key: string;
      url: string;
    };
  const op = (id: string, body: object, key?: string) => {
    const call = request(server).post(`/api/bills/${id}/ops`);
    return (key ? call.set("X-Bill-Key", key) : call).send(body);
  };

  describe("pages", () => {
    it("runs only its own script", async () => {
      const res = await request(server).get("/").expect(200);
      const script = /<script>([\s\S]*?)<\/script>/.exec(res.text)![1]!;
      const hash = createHash("sha256").update(script).digest("base64");
      const policy = res.headers["content-security-policy"]!;
      expect(policy).toContain(`script-src 'sha256-${hash}'`);
      expect(/script-src [^;]*unsafe-inline/.test(policy)).toBe(false);
      expect(policy).toContain("https://gemini.google.com");
    });

    it("gives a bill its own page, hidden from search engines and caches", async () => {
      const { bill, url } = await create({ title: "</script><b>Pier" });
      expect(url).toBe(`https://splittel.test/b/${bill.id}`);
      const res = await request(server).get(`/b/${bill.id}`).expect(200);
      expect(res.headers["cache-control"]).toBe("no-store");
      expect(res.headers["x-robots-tag"]).toBe("noindex");
      expect(res.text).toContain('<html lang="he"');
      expect(res.text).not.toContain("</script><b>");
      expect(res.text).toContain("Hummus");
    });

    it("says honestly that a bill does not exist", async () => {
      const res = await request(server).get("/b/nothing").expect(404);
      expect(res.text).toContain('"missing":true');
    });

    it("keeps old links working and forgets the bill everywhere after deletion", async () => {
      const board = await parseAndSplitBill({
        title: "Old Place",
        currency: "ILS",
        raw_items: [{ item_name: "Falafel", price: 30, quantity: 2 }],
        people: ["Dan", "Noa"],
        assignments: { Dan: ["Falafel"] },
      });
      await runtime.store.saveBill(board);
      const page = await request(server).get(`/ui/bill-board?bill_id=${board.bill_id}`).expect(200);
      expect(page.text).toContain("Falafel");
      const { bill } = (await request(server).get(`/api/bills/${board.bill_id}`).expect(200)).body;
      const split = computeSplit(bill);
      expect(split.total).toBe(Math.round(board.grand_total * 100));
      expect(split.people[0]!.total).toBe(split.total);

      const shared = await runtime.book.add({ ...bill, id: "fromChat" });
      await runtime.store.saveBill({ ...board, bill_id: "fromChat" });
      await request(server).delete("/api/bills/fromChat").set("X-Bill-Key", shared.key).expect(204);
      await request(server).get("/b/fromChat").expect(404);
    });

    it("has a privacy policy and terms in three languages", async () => {
      for (const path of ["/privacy", "/terms"]) {
        const he = await request(server).get(`${path}?lang=he`).expect(200);
        expect(he.text).toContain('dir="rtl"');
        const ru = await request(server).get(path).set("Accept-Language", "ru-RU,ru;q=0.9").expect(200);
        expect(ru.text).toContain('lang="ru"');
        const en = await request(server).get(path).set("Accept-Language", "fr").expect(200);
        expect(en.text).toContain('lang="en"');
      }
      const privacy = (await request(server).get("/privacy?lang=en")).text;
      expect(privacy).toContain("Google Gemini");
      expect(privacy).toContain("90 days");
      expect(privacy).toContain("Public receipt and menu prices");
      expect(privacy).toContain("Future versions may introduce advertising");
      expect(privacy).not.toContain("no ads, no analytics");
    });

    it("serves what an installed app needs", async () => {
      const manifest = await request(server).get("/manifest.webmanifest").expect(200);
      const { icons } = JSON.parse(manifest.text ?? manifest.body.toString()) as {
        icons: Array<{ src: string }>;
      };
      for (const { src } of icons) {
        await request(server).get(src).expect(200).expect("Content-Type", /png/);
      }
      await request(server).get("/icons/preview.png").expect(200);
      await request(server).get("/sw.js").expect(200).expect("Content-Type", /javascript/);
      await request(server).get("/.well-known/assetlinks.json").expect(200);
      const robots = await request(server).get("/robots.txt").expect(200);
      expect(robots.text).toContain("Disallow: /b/");
    });
  });

  describe("shared bills", () => {
    it("lets friends mark dishes without a key and counts their shares", async () => {
      const { bill } = await create();
      await op(bill.id, { type: "claim", item: "1", name: "Mark", units: 1 }).expect(200);
      await op(bill.id, { type: "claim", item: "2", name: "Mark", units: 1 }).expect(200);
      const res = await op(bill.id, { type: "claim", item: "2", name: "Anna", units: 2 }).expect(200);
      const split = computeSplit(res.body.bill as Bill);
      expect(split.people.map((p) => [p.name, p.total])).toEqual([
        ["Anna", 6380],
        ["Mark", 7810],
      ]);
      expect(split.left.total).toBe(0);

      const off = await op(bill.id, { type: "claim", item: "1", name: "mark", units: 0 }).expect(200);
      expect((off.body.bill as Bill).items[0]!.claims).toEqual([]);
    });

    it("does not lose marks that arrive at the same moment", async () => {
      const { bill } = await create();
      const names = Array.from({ length: 12 }, (_, i) => `Friend ${i}`);
      await Promise.all(names.map((name) => op(bill.id, { type: "claim", item: "2", name, units: 1 })));
      const now = (await request(server).get(`/api/bills/${bill.id}`)).body.bill as Bill;
      expect(now.items[1]!.claims).toHaveLength(12);
      expect(now.rev).toBe(13);
    });

    it("lets only the author change or delete the bill", async () => {
      const { bill, key } = await create();
      const edit = { type: "edit", edit: { tipPercent: 15 } };
      await op(bill.id, edit).expect(403);
      await op(bill.id, edit, "guess").expect(403);
      const res = await op(bill.id, edit, key).expect(200);
      expect(res.body.bill.tipPercent).toBe(15);
      expect(JSON.stringify(res.body)).not.toContain(key);

      await request(server).delete(`/api/bills/${bill.id}`).expect(403);
      await request(server).delete(`/api/bills/${bill.id}`).set("X-Bill-Key", key).expect(204);
      await request(server).get(`/api/bills/${bill.id}`).expect(404);
      await op(bill.id, { type: "join", name: "Late" }).expect(404);
    });

    it("records, updates and detaches public restaurant prices on bill lifecycle", async () => {
      const { bill, key } = await create({
        title: "Catalog Bistro",
        meta: {
          receiptDate: "2026-12-20",
          receiptTime: "19:45",
          venueCity: "Haifa",
          venueAddress: "Ben Gurion 12",
          ocrEngine: "gemini",
        },
      });
      let prices = await runtime.priceCatalog.queryPrices({ restaurant: "Catalog Bistro", city: "Haifa" });
      expect(prices.some((p) => p.item_name === "Beer" && p.avg_unit_price_minor === 2900)).toBe(true);

      await op(
        bill.id,
        {
          type: "edit",
          edit: {
            items: [
              { id: "1", name: "Hummus", qty: 1, price: 4500 },
              { id: "2", name: "Beer", qty: 3, price: 9000 },
            ],
          },
        },
        key
      ).expect(200);
      prices = await runtime.priceCatalog.queryPrices({ restaurant: "Catalog Bistro", dish: "Beer" });
      expect(prices[0]).toMatchObject({
        venue_city: "Haifa",
        avg_unit_price_minor: 3000,
        last_receipt_date: "2026-12-20",
      });

      await request(server).delete(`/api/bills/${bill.id}`).set("X-Bill-Key", key).expect(204);
      prices = await runtime.priceCatalog.queryPrices({ restaurant: "Catalog Bistro", dish: "Beer" });
      expect(prices).toHaveLength(1);
      const stored = (await runtime.priceCatalog.listReceipts()).find((r) => r.restaurant_name === "Catalog Bistro");
      expect(stored?.source_ref_hash).toBeNull();
    });

    it("rejects nonsense", async () => {
      const bad = [
        { items: [] },
        { items: [{ name: "x", qty: 1, price: 1.5 }] },
        { items: [{ name: "x", qty: 1, price: -5 }] },
        { extra: -20000 },
        { tipPercent: 500 },
        { currency: "shekel" },
        { id: "mine" },
      ];
      for (const part of bad) {
        await request(server).post("/api/bills").send({ ...NEW_BILL, ...part }).expect(400);
      }
      await request(server).post("/api/bills").set("Content-Type", "application/json").send("{").expect(400);
      const { bill } = await create();
      await op(bill.id, { type: "claim", item: "77", name: "Mark", units: 1 }).expect(400);
      await op(bill.id, { type: "join", name: "   " }).expect(400);
      await op(bill.id, { type: "drop table" }).expect(400);
    });

    it("sends the current bill first, then every change, then the deletion", async () => {
      const { bill, key } = await create();
      const got: Array<Bill | null> = [];
      const finished = new Promise<void>((done, fail) => {
        http
          .get(`${base}/api/bills/${bill.id}/events`, (res) => {
            expect(res.headers["content-type"]).toContain("text/event-stream");
            res.on("data", (chunk: Buffer) => {
              for (const line of chunk.toString().split("\n")) {
                if (line.startsWith("data: ")) got.push(JSON.parse(line.slice(6)).bill);
              }
              if (got.length === 1) void op(bill.id, { type: "join", name: "Mark" }).then();
              if (got.length === 2) {
                void request(server).delete(`/api/bills/${bill.id}`).set("X-Bill-Key", key).then();
              }
              if (got.at(-1) === null) done();
            });
          })
          .on("error", fail);
      });
      await finished;
      expect(got.map((b) => b?.people ?? null)).toEqual([["Anna"], ["Anna", "Mark"], null]);
      await request(server).get(`/api/bills/${bill.id}/events`).expect(404);
    });

    it("draws a QR code of the link", async () => {
      const { bill } = await create();
      await request(server).get(`/api/bills/${bill.id}/qr.svg`).expect(200).expect("Content-Type", /svg/);
      await request(server).get("/api/bills/nothing/qr.svg").expect(404);
    });
  });

  describe("reading a photo", () => {
    it("accepts only pictures and at most five a minute", async () => {
      await request(server).post("/api/receipts/scan").send({ text: "x" }).expect(400);
      const codes: number[] = [];
      for (let i = 0; i < 5; i++) {
        codes.push((await request(server).post("/api/receipts/scan").send({})).status);
      }
      expect(codes).toEqual([400, 400, 400, 400, 429]);
    });

    it("turns what was read into lines in the smallest units", () => {
      const draft = toDraft(
        {
          title: "Pier",
          items: [
            { item_name: "Beer", price: 29, quantity: 3 },
            { item_name: "Olives", price: 3.33, quantity: 3, line_total: 10 },
          ],
          taxAmount: 0,
          serviceCharge: 12.5,
          discount: 5,
          total: 104.5,
        } as never,
        "ILS"
      );
      expect(draft).toEqual({
        title: "Pier",
        currency: "ILS",
        items: [
          { name: "Beer", qty: 3, price: 8700 },
          { name: "Olives", qty: 3, price: 1000 },
        ],
        extra: 750,
        total: 10450,
        rough: true,
      });
    });
  });

  it("keeps the history of linked accounts apart", async () => {
    const token = (subject: string) =>
      runtime.oauthProvider.issueAccessToken({
        clientId: "google-connected-apps",
        subject,
        resource: "https://splittel.test/mcp",
      });
    const [alice, bob] = await Promise.all([token("user_alice"), token("user_bob")]);
    const board = await parseAndSplitBill({
      title: "Trattoria",
      raw_items: [{ item_name: "Pizza", price: 60 }],
      people: ["Alice"],
      ownerSub: "user_alice",
    });
    await runtime.store.saveBill(board);

    const history = (t: string) =>
      request(server).get("/api/user/history").set("Authorization", `Bearer ${t}`).expect(200);
    expect((await history(alice)).body.count).toBe(1);
    expect((await history(bob)).body.count).toBe(0);
    await request(server).get("/api/user/history").expect(401);
    // The old "sign in" gave a token to anybody who typed an email.
    await request(server).post("/api/auth/google").send({ email: "a@example.com" }).expect(404);
  });
});
