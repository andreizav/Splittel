import { resolve } from "node:path";
import express, { Router, type NextFunction, type Request, type Response } from "express";
import rateLimit, { ipKeyGenerator, type RateLimitRequestHandler } from "express-rate-limit";
import QRCode from "qrcode";
import { toMinor, type Bill } from "../core/bill.js";
import { billOpSchema, currencyCode, newBillSchema } from "../core/schema.js";
import type { ParsedReceiptData } from "../domain/receiptParser.js";
import type { BillBook } from "../store/billBook.js";
import type { PriceCatalog } from "../store/priceCatalog.js";
import { pickLanguage } from "./language.js";
import { legalPage } from "./legal.js";
import { ASSETS_DIR, pageScriptHash, renderPage } from "./page.js";

export interface WebDeps {
  book: BillBook;
  priceCatalog?: PriceCatalog;
  publicUrl: string;
  clientIp: (req: Request) => string;
  scanLimiter: RateLimitRequestHandler;
  readReceipt: (photo: Buffer, currency: string, address: string, signal: AbortSignal) => Promise<ParsedReceiptData>;
  /** Bills from chats, also those made before the shared bill existed: old links must keep working. */
  chatBills: {
    find: (id: string) => Promise<Bill | undefined>;
    forget: (id: string) => Promise<void>;
  };
}

/** Android opens links to this site in the app when the app is signed with one of these keys. */
const ANDROID_APP = {
  package: "com.andreizav.splittel",
  fingerprints: [
    // Google Play signs the app: the current key, its post-quantum part and the first key.
    "85:94:B4:99:28:05:3F:0F:98:96:79:40:72:6F:41:F9:ED:37:C2:03:23:57:99:FA:25:97:C2:F7:26:3E:29:1B",
    "A1:66:1A:9D:B5:39:74:DF:E9:87:66:38:0A:55:30:09:12:14:BC:5B:B2:D7:72:10:E3:58:CE:A2:E3:D4:1F:49",
    "CD:B7:07:48:E1:C1:8D:C6:DC:A8:D2:D5:33:9E:F2:4B:04:E0:86:44:DB:D8:5A:FB:AB:AB:EB:0D:0A:FF:9C:DE",
    // The upload key (~/Documents/splittel-play), for builds installed by hand.
    "D9:1E:EA:3D:0D:6F:E2:69:82:2E:57:CD:3A:6C:C5:00:96:F5:5A:C3:DA:D0:18:B9:D3:CC:E2:B3:C9:93:18:67",
  ],
};

const MANIFEST = {
  id: "/",
  name: "Splittel",
  short_name: "Splittel",
  description: "Take a photo of the receipt, share a link, everyone marks what they had.",
  start_url: "/?source=app",
  scope: "/",
  display: "standalone",
  background_color: "#f3f6f4",
  theme_color: "#f3f6f4",
  categories: ["food", "productivity", "utilities"],
  icons: [
    { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
    { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
  ],
};

export function createWebRouter(deps: WebDeps): Router {
  const router = Router();
  const base = deps.publicUrl.replace(/\/+$/, "");
  const limit = (perMinute: number) =>
    rateLimit({
      windowMs: 60_000,
      limit: perMinute,
      standardHeaders: "draft-7",
      legacyHeaders: false,
      keyGenerator: (req) => ipKeyGenerator(deps.clientIp(req)),
      message: { error: "too_many_requests" },
    });

  // ------------------------------------------------------------------ pages

  const sendPage = (res: Response, options: Omit<Parameters<typeof renderPage>[0], "publicUrl">) => {
    const policy = String(res.getHeader("Content-Security-Policy") ?? "");
    res.setHeader(
      "Content-Security-Policy",
      policy.replace(/script-src [^;]*/, `script-src ${pageScriptHash()}`)
    );
    res.type("html").send(renderPage({ ...options, publicUrl: base }));
  };

  const theme = (req: Request) =>
    req.query.theme === "dark" || req.query.theme === "light" ? req.query.theme : undefined;

  router.get(["/", "/new"], (req, res) => {
    res.setHeader("Cache-Control", "no-cache");
    sendPage(res, { theme: theme(req) });
  });

  const billPage = async (req: Request, res: Response) => {
    const id = String(req.params.id ?? req.query.bill_id ?? "").trim();
    let bill = id ? await deps.book.get(id) : undefined;
    if (id && !bill) {
      const old = await deps.chatBills.find(id);
      if (old) bill = (await deps.book.add(old)).bill;
    }
    // Names of friends are inside: neither search engines nor caches may keep this page.
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Robots-Tag", "noindex");
    if (id && !bill) res.status(404);
    sendPage(res, { bill: bill ?? null, missing: Boolean(id && !bill), theme: theme(req) });
  };
  router.get("/b/:id", billPage);
  router.get("/ui/bill-board", billPage);

  for (const kind of ["privacy", "terms"] as const) {
    router.get(`/${kind}`, (req, res) => {
      const asked = typeof req.query.lang === "string" ? req.query.lang : undefined;
      res.type("html").send(legalPage(kind, pickLanguage(asked, req.headers["accept-language"])));
    });
  }

  router.get("/manifest.webmanifest", (_req, res) => {
    res.type("application/manifest+json").send(JSON.stringify(MANIFEST));
  });
  router.get("/sw.js", (_req, res) => {
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(resolve(ASSETS_DIR, "sw.js"));
  });
  router.use("/icons", express.static(resolve(ASSETS_DIR, "icons"), { maxAge: "7d", index: false }));
  router.get("/robots.txt", (_req, res) => {
    res.type("text").send("User-agent: *\nDisallow: /b/\nDisallow: /pay/\nDisallow: /api/\n");
  });
  router.get("/.well-known/assetlinks.json", (_req, res) => {
    res.json([
      {
        relation: ["delegate_permission/common.handle_all_urls"],
        target: {
          namespace: "android_app",
          package_name: ANDROID_APP.package,
          sha256_cert_fingerprints: ANDROID_APP.fingerprints,
        },
      },
    ]);
  });

  // ----------------------------------------------------------- shared bills

  // A whole table often sits behind one address of the café Wi-Fi.
  const api = Router();
  api.use(limit(600));
  api.use((_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });

  const key = (req: Request): string | undefined => {
    const value = req.headers["x-bill-key"];
    return typeof value === "string" ? value : undefined;
  };
  const STATUS = { not_found: 404, not_author: 403, invalid: 400 } as const;

  api.post("/bills", limit(20), async (req, res) => {
    const input = newBillSchema.safeParse(req.body);
    if (!input.success) return void res.status(400).json({ error: "invalid" });
    const { meta, ...billInput } = input.data;
    const { bill, key: authorKey } = await deps.book.create(billInput);
    await deps.priceCatalog?.recordBill(bill, meta).catch((error: unknown) => {
      console.warn("[@Splittel] Public price catalog write failed:", (error as Error).message);
    });
    res.status(201).json({ bill, key: authorKey, url: `${base}/b/${bill.id}` });
  });

  api.get("/bills/:id", async (req, res) => {
    const bill = await deps.book.get(req.params.id);
    if (!bill) return void res.status(404).json({ error: "not_found" });
    res.json({ bill });
  });

  api.post("/bills/:id/ops", async (req, res) => {
    const op = billOpSchema.safeParse(req.body);
    if (!op.success) return void res.status(400).json({ error: "invalid" });
    const result = await deps.book.apply(req.params.id, op.data, key(req));
    if (!result.ok) return void res.status(STATUS[result.reason]).json({ error: result.reason });
    if (op.data.type === "edit") {
      await deps.priceCatalog?.recordBill(result.bill).catch((error: unknown) => {
        console.warn("[@Splittel] Public price catalog update failed:", (error as Error).message);
      });
    }
    res.json({ bill: result.bill });
  });

  api.delete("/bills/:id", async (req, res) => {
    const result = await deps.book.remove(req.params.id, key(req));
    if (!result.ok) return void res.status(STATUS[result.reason]).json({ error: result.reason });
    await deps.priceCatalog?.detachBill(req.params.id).catch((error: unknown) => {
      console.warn("[@Splittel] Public price catalog detach failed:", (error as Error).message);
    });
    await deps.chatBills.forget(req.params.id);
    res.status(204).end();
  });

  api.get("/bills/:id/qr.svg", async (req, res) => {
    if (!(await deps.book.get(req.params.id))) return void res.status(404).end();
    const svg = await QRCode.toString(`${base}/b/${req.params.id}`, { type: "svg", margin: 2 });
    res.type("image/svg+xml").send(svg);
  });

  /** Live changes. The current bill comes first, so a phone that was asleep catches up at once. */
  api.get("/bills/:id/events", async (req, res) => {
    const id = req.params.id;
    const send = (message: unknown) => {
      if (!res.writableEnded) res.write(`data: ${JSON.stringify(message)}\n\n`);
    };
    const waiting: unknown[] = [];
    let ready = false;
    const stop = deps.book.subscribe(id, (m) => (ready ? send(m) : waiting.push(m)));
    const bill = await deps.book.get(id);
    if (!bill) {
      stop();
      return void res.status(404).json({ error: "not_found" });
    }
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    });
    send({ bill });
    waiting.forEach(send);
    ready = true;
    const ping = setInterval(() => res.write(": ping\n\n"), 25_000);
    ping.unref();
    req.on("close", () => {
      clearInterval(ping);
      stop();
    });
  });

  // ------------------------------------------------------------ the receipt

  /** The photo lives only in memory while it is being read. */
  api.post(
    "/receipts/scan",
    deps.scanLimiter,
    express.raw({ type: "image/*", limit: "12mb" }),
    async (req, res) => {
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        return void res.status(400).json({ error: "invalid" });
      }
      const hint = currencyCode.safeParse(req.query.currency);
      const cancelled = new AbortController();
      res.on("close", () => cancelled.abort());
      const parsed = await deps.readReceipt(
        req.body,
        hint.success ? hint.data : "ILS",
        deps.clientIp(req),
        cancelled.signal
      );
      if (parsed.items.length === 0) return void res.status(422).json({ error: "unreadable" });
      const fallbackCurrency = hint.success ? hint.data : "ILS";
      const scanId = await deps.priceCatalog
        ?.recordScan(parsed, fallbackCurrency)
        .catch((error: unknown) => {
          console.warn("[@Splittel] Public price catalog scan write failed:", (error as Error).message);
          return undefined;
        });
      const draft = toDraft(parsed, fallbackCurrency);
      const ocrEngine =
        parsed.ocrEngine === "gemini" || parsed.ocrEngine === "tesseract"
          ? parsed.ocrEngine
          : undefined;
      const meta = {
        ...(scanId ? { scanId } : {}),
        ...(parsed.receiptDate ? { receiptDate: parsed.receiptDate } : {}),
        ...(parsed.receiptTime ? { receiptTime: parsed.receiptTime } : {}),
        ...(parsed.venueCity ? { venueCity: parsed.venueCity } : {}),
        ...(parsed.venueAddress ? { venueAddress: parsed.venueAddress } : {}),
        ...(ocrEngine ? { ocrEngine } : {}),
      };
      res.json(Object.keys(meta).length > 0 ? { ...draft, meta } : draft);
    }
  );

  router.use("/api", api);
  router.use("/api", (_req, res) => void res.status(404).json({ error: "not_found" }));

  return router;
}

/** Last in the chain: a short answer for the phone, the details only in the log. */
export function handleErrors(
  error: unknown,
  _req: Request,
  res: Response,
  next: NextFunction
): void {
  if (res.headersSent) return next(error);
  const status = (error as { status?: number }).status ?? 500;
  if (status < 500) {
    res.status(status).json({ error: status === 413 ? "too_large" : "invalid" });
    return;
  }
  console.error("[@Splittel] Request failed:", error);
  res.status(500).json({ error: "server" });
}

/** What the phone shows on the "Check the receipt" screen, in minor units. */
export function toDraft(parsed: ParsedReceiptData, fallbackCurrency: string) {
  const currency = parsed.detectedCurrency ?? fallbackCurrency;
  const minor = (n: number | undefined) => toMinor(n ?? 0, currency);
  return {
    title: parsed.title ?? "",
    currency,
    items: parsed.items.map((i) => ({
      name: i.item_name,
      qty: i.quantity ?? 1,
      price: minor(i.line_total ?? i.price * (i.quantity ?? 1)),
    })),
    extra: minor(parsed.taxAmount) + minor(parsed.serviceCharge) - minor(parsed.discount),
    /** 0 when the total could not be read. */
    total: minor(parsed.total),
    /** Gemini did not answer and only the letters were recognized: mistakes are likely. */
    rough: parsed.ocrEngine !== "gemini",
  };
}
