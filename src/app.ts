import express, {
  type Express,
  type Request,
  type Response,
} from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import {
  getOAuthProtectedResourceMetadataUrl,
  mcpAuthRouter,
} from "@modelcontextprotocol/sdk/server/auth/router.js";
import { validateStartupEnv, type AppConfig } from "./config/env.js";
import { LedgerStore } from "./store/ledgerStore.js";
import { BillBook } from "./store/billBook.js";
import { PriceCatalog } from "./store/priceCatalog.js";
import { boardToBill } from "./domain/boardToBill.js";
import { shutdownOcrWorkers } from "./domain/receiptParser.js";
import { foodPriceTracker } from "./domain/foodPriceTracker.js";
import {
  SPLITTEL_SCOPES,
  SplittelOAuthProvider,
} from "./auth/oauthProvider.js";
import {
  createMcpBearerGate,
  requireAccountLinking,
} from "./auth/middleware.js";
import {
  SPLITTEL_APP_DESCRIPTION,
  SPLITTEL_APP_HANDLE,
  SPLITTEL_APP_NAME,
  SPLITTEL_CATEGORY,
  SPLITTEL_SERVER_INSTRUCTIONS,
  SPLITTEL_UI_RESOURCE_URI,
} from "./mcp/server.js";
import { McpTransportManager } from "./mcp/transportManager.js";
import { RedisBillSync } from "./storage/redisSync.js";
import { GeminiBudget } from "./reader/budget.js";
import { GeminiReader } from "./reader/gemini.js";
import { readReceipt } from "./reader/read.js";
import { createWebRouter, handleErrors } from "./web/routes.js";

export interface SplittelRuntime {
  app: Express;
  store: LedgerStore;
  book: BillBook;
  priceCatalog: PriceCatalog;
  redisSync: RedisBillSync;
  oauthProvider: SplittelOAuthProvider;
  transportManager: McpTransportManager;
  shutdown: () => Promise<void>;
}

/**
 * Resolves the real client IP behind Railway / Cloud Run edge proxies.
 * Railway's edge sets `X-Real-IP` to the true client address, while `req.ip`
 * (with `trust proxy = 1`) may resolve to a rotating internal hop address.
 */
export function resolveClientIp(req: Request): string {
  const realIpHeader = req.headers["x-real-ip"];
  const realIp = (Array.isArray(realIpHeader) ? realIpHeader[0] : realIpHeader)
    ?.trim();
  if (realIp) return realIp;
  return req.ip ?? req.socket.remoteAddress ?? "127.0.0.1";
}

/** Reading a photo costs a request to Gemini, so every address has a small number of tries per minute. */
export function createReceiptScanLimiter(maxScansPerMinute = 5) {
  return rateLimit({
    windowMs: 1 * 60 * 1000, // 1 minute window
    max: maxScansPerMinute,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => ipKeyGenerator(resolveClientIp(req)),
    message: { error: "too_many_requests" },
  });
}

/**
 * Validates whether a browser `Origin` is authorized for cross-origin iframe / MCP calls:
 * Allows `https://*.google.com`, `https://*.gemini.google.com`, `cleanBaseUrl`,
 * sandboxed `Origin: null` iframes, and localhost in dev/test.
 */
export function isAllowedCorsOrigin(
  origin: string | undefined,
  cleanBaseUrl: string,
  nodeEnv: AppConfig["NODE_ENV"]
): boolean {
  // Server-to-server MCP calls, curl, Supertest, or sandboxed `allow-scripts` iframes
  if (!origin || origin === "null") {
    return true;
  }

  let parsedOrigin: URL;
  try {
    parsedOrigin = new URL(origin);
  } catch {
    return false;
  }

  // Exact match with our own public base URL origin
  try {
    const selfOrigin = new URL(cleanBaseUrl).origin;
    if (parsedOrigin.origin === selfOrigin) {
      return true;
    }
  } catch {
    // Ignore malformed base URL
  }

  const host = parsedOrigin.hostname.toLowerCase();

  // Official Google & Gemini hosts (`https://*.google.com`, `https://*.gemini.google.com`)
  if (
    parsedOrigin.protocol === "https:" &&
    (host === "google.com" ||
      host.endsWith(".google.com") ||
      host === "gemini.google.com" ||
      host.endsWith(".gemini.google.com"))
  ) {
    return true;
  }

  // Local development & test origins
  if (
    nodeEnv !== "production" &&
    (host === "localhost" || host === "127.0.0.1" || host === "[::1]")
  ) {
    return true;
  }

  return false;
}

export function assertStrictProductionEnv(appConfig: AppConfig): void {
  if (appConfig.NODE_ENV !== "production") return;
  if (!/^postgres(?:ql)?:\/\/.+/i.test(appConfig.DATABASE_URL.trim())) {
    throw new Error("Strict production startup error: DATABASE_URL is required.");
  }
  if (appConfig.STORAGE_DRIVER === "memory") {
    throw new Error(
      'Strict production startup error: STORAGE_DRIVER="memory" is forbidden when NODE_ENV="production".'
    );
  }
}

export async function createSplittelRuntime(
  appConfig: AppConfig
): Promise<SplittelRuntime> {
  // 1. Validate the environment at startup
  assertStrictProductionEnv(appConfig);
  const envReport = validateStartupEnv(appConfig);
  if (appConfig.NODE_ENV !== "test" && envReport.warnings.length > 0) {
    for (const warning of envReport.warnings) {
      console.warn(`[@Splittel] Startup diagnostic: ${warning}`);
    }
  }

  const app = express();
  const cleanBaseUrl = appConfig.PUBLIC_BASE_URL.replace(/\/+$/, "");

  if (appConfig.TRUST_PROXY) {
    app.set("trust proxy", 1);
  }

  if (appConfig.NODE_ENV === "production") {
    app.use((req, res, next) => {
      if (req.path === "/health") {
        next();
        return;
      }
      const proto = req.headers["x-forwarded-proto"];
      const isSecure = req.secure || proto === "https";
      if (!isSecure) {
        res.status(403).json({
          error: "https_required",
          error_description: "@Splittel Remote MCP Server requires HTTPS.",
        });
        return;
      }
      next();
    });
  }

  // 2. CSP & Framing tuned for Gemini & Google Search AI Mode sandboxed iframes
  app.use(
    helmet({
      frameguard: false,
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: { policy: "cross-origin" },
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          // The page itself narrows this to the hash of its only script.
          scriptSrc: ["'none'"],
          imgSrc: ["'self'", "data:", "blob:"],
          connectSrc: ["'self'", cleanBaseUrl],
          workerSrc: ["'self'"],
          frameAncestors: [
            "'self'",
            "https://*.google.com",
            "https://*.gemini.google.com",
            "https://gemini.google.com",
            "https://www.google.com",
            "http://localhost:*",
            "https://localhost:*",
          ],
        },
      },
    })
  );

  // 3. Strict CORS Policy for Google Connected Apps (`*.google.com`, `*.gemini.google.com`)
  app.use(
    cors({
      origin: (origin, callback) => {
        if (isAllowedCorsOrigin(origin, cleanBaseUrl, appConfig.NODE_ENV)) {
          callback(null, true);
        } else {
          callback(null, false);
        }
      },
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: [
        "Content-Type",
        "Accept",
        "Authorization",
        "Mcp-Session-Id",
        "Mcp-Protocol-Version",
        "Last-Event-ID",
        "X-Bill-Key",
      ],
      exposedHeaders: [
        "Mcp-Session-Id",
        "Mcp-Protocol-Version",
        "WWW-Authenticate",
        "RateLimit-Limit",
        "RateLimit-Remaining",
        "RateLimit-Reset",
      ],
    })
  );

  // 4. Rate Limiting: max 60 requests/minute per IP on `/mcp` and the pages
  const mcpAndWidgetLimiter = rateLimit({
    windowMs: appConfig.RATE_LIMIT_WINDOW_MS,
    limit: appConfig.RATE_LIMIT_MAX_REQUESTS,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    keyGenerator: (req) => ipKeyGenerator(resolveClientIp(req)),
    message: {
      error: "rate_limit_exceeded",
      error_description:
        "Too many requests from this IP. Maximum 60 requests per minute allowed.",
    },
  });

  app.use("/mcp", mcpAndWidgetLimiter);
  app.use(["/ui/bill-board", "/b"], mcpAndWidgetLimiter);

  // Strict per-IP/User Receipt Scan Limiter (5 scans/minute default)
  const runtimeReceiptScanLimiter = createReceiptScanLimiter(
    appConfig.RECEIPT_SCAN_RATE_LIMIT_MAX
  );
  // 5. Initialize Redis Sync & PostgreSQL/PostGIS Store
  const redisSync = new RedisBillSync({
    redisUrl: appConfig.REDIS_URL,
    enabled: appConfig.STORAGE_DRIVER !== "memory",
  });
  await redisSync.initialize();

  const store = new LedgerStore({
    databaseUrl: appConfig.DATABASE_URL,
    driver: appConfig.STORAGE_DRIVER,
    strict:
      appConfig.NODE_ENV === "production" || appConfig.STORAGE_DRIVER === "postgres",
    publicBaseUrl: cleanBaseUrl,
    redisSync,
  });
  await store.initialize();

  const priceCatalog = new PriceCatalog(store.getPgPool());
  await priceCatalog.initialize();

  const book = new BillBook(store.getPgPool(), redisSync, (id) =>
    priceCatalog.detachBill(id).catch((error: unknown) => {
      console.warn("[@Splittel] Public price catalog detach failed:", (error as Error).message);
    })
  );
  await book.initialize();

  const oauthProvider = new SplittelOAuthProvider({
    issuerUrl: appConfig.OAUTH_ISSUER_URL,
    audience: appConfig.OAUTH_AUDIENCE,
    jwtSecret: appConfig.JWT_SECRET,
    jwksUri: appConfig.OAUTH_JWKS_URI || undefined,
  });

  const issuerUrl = new URL(appConfig.OAUTH_ISSUER_URL);
  const resourceServerUrl = new URL(`${cleanBaseUrl}/mcp`);
  const resourceMetadataUrl =
    getOAuthProtectedResourceMetadataUrl(resourceServerUrl);

  // Mount standard MCP OAuth 2.1 Authorization + Discovery Router at root
  app.use(
    mcpAuthRouter({
      provider: oauthProvider,
      issuerUrl,
      baseUrl: new URL(cleanBaseUrl),
      resourceServerUrl,
      resourceName: "Splittel (@Splittel) Remote MCP Server",
      scopesSupported: [...SPLITTEL_SCOPES],
      serviceDocumentationUrl: new URL(`${cleanBaseUrl}/.well-known/mcp.json`),
    })
  );

  app.get("/.well-known/oauth-protected-resource", (_req, res) => {
    res.json({
      resource: resourceServerUrl.href,
      authorization_servers: [issuerUrl.href],
      scopes_supported: [...SPLITTEL_SCOPES],
      bearer_methods_supported: ["header"],
      resource_name: "Splittel (@Splittel) Remote MCP Server",
      resource_documentation: `${cleanBaseUrl}/.well-known/mcp.json`,
      google_auth_platform: {
        use_this_client_for_an_ai_powered_agent: true,
      },
    });
  });

  // Google Connected Apps & Remote MCP Discovery Manifest
  app.get("/.well-known/mcp.json", (_req, res) => {
    res.json({
      name: SPLITTEL_APP_NAME,
      handle: SPLITTEL_APP_HANDLE,
      category: SPLITTEL_CATEGORY,
      description: SPLITTEL_APP_DESCRIPTION,
      version: "1.0.0",
      instructions: SPLITTEL_SERVER_INSTRUCTIONS,
      primary_integration_route: "Remote MCP Server (HTTPS / SSE)",
      endpoints: {
        mcp_streamable_http: `${cleanBaseUrl}/mcp`,
        mcp_sse: `${cleanBaseUrl}/sse`,
        mcp_sse_messages: `${cleanBaseUrl}/messages`,
        ui_bill_board: `${cleanBaseUrl}/`,
        oauth_protected_resource: resourceMetadataUrl,
        oauth_authorization_server: `${cleanBaseUrl}/.well-known/oauth-authorization-server`,
        oidc_userinfo: `${cleanBaseUrl}/userinfo`,
        terms_of_service: `${cleanBaseUrl}/terms`,
        privacy_policy: `${cleanBaseUrl}/privacy`,
      },
      authentication: {
        protocol: "OAuth 2.1 Authorization Code Flow with PKCE",
        scopes: [...SPLITTEL_SCOPES],
        free_tier_zero_auth_tools: [
          "parse_and_split_bill",
          "calculate_group_balance",
          "generate_payment_card",
          "get_food_price_index",
        ],
        account_linking_required_tools: ["settle_up_action"],
        use_this_client_for_an_ai_powered_agent: true,
      },
      ui_resources: [SPLITTEL_UI_RESOURCE_URI],
      tools: [
        {
          name: "parse_and_split_bill",
          readOnlyHint: true,
          authRequired: false,
          uiResourceUri: SPLITTEL_UI_RESOURCE_URI,
        },
        {
          name: "calculate_group_balance",
          readOnlyHint: true,
          authRequired: false,
        },
        {
          name: "generate_payment_card",
          readOnlyHint: true,
          authRequired: false,
        },
        {
          name: "get_food_price_index",
          readOnlyHint: true,
          authRequired: false,
        },
        {
          name: "settle_up_action",
          destructiveHint: true,
          authRequired: true,
        },
      ],
    });
  });

  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ extended: true, limit: "1mb" }));

  // ===========================================================================
  // REMOTE MCP PROTOCOL ENDPOINTS (Zero-Auth Free Tier + Account Linking Gate)
  // ===========================================================================
  const transportManager = new McpTransportManager({
    store,
    book,
    priceCatalog,
    publicBaseUrl: cleanBaseUrl,
  });

  const bearerGate = createMcpBearerGate({
    verifier: oauthProvider,
    resourceMetadataUrl,
    enforceOnAllMcp: appConfig.OAUTH_ENFORCE_ON_ALL_MCP,
    protectedToolNames: ["settle_up_action"],
    requiredScopes: [...SPLITTEL_SCOPES],
  });

  app.post(
    "/mcp",
    bearerGate,
    async (req: Request, res: Response) => {
      try {
        await transportManager.handlePostMcp(req, res);
      } catch (error) {
        if (!res.headersSent) {
          res.status(500).json({
            jsonrpc: "2.0",
            error: {
              code: -32603,
              message:
                error instanceof Error ? error.message : "Internal MCP error",
            },
            id: null,
          });
        }
      }
    }
  );

  app.get("/mcp", bearerGate, async (req: Request, res: Response) => {
    await transportManager.handleGetMcp(req, res);
  });

  app.delete("/mcp", bearerGate, async (req: Request, res: Response) => {
    await transportManager.handleDeleteMcp(req, res);
  });

  app.get("/sse", bearerGate, async (req: Request, res: Response) => {
    await transportManager.handleLegacySseConnect(req, res);
  });

  app.post(
    "/messages",
    bearerGate,
    async (req: Request, res: Response) => {
      await transportManager.handleLegacySseMessage(req, res);
    }
  );

  // ===========================================================================
  // OIDC & ACCOUNT-LINKED ENDPOINTS (History & SBP/Stripe Personal Payment Setup)
  // ===========================================================================
  const accountAuth = requireAccountLinking({
    verifier: oauthProvider,
    resourceMetadataUrl,
  });

  app.get("/userinfo", accountAuth, (req: Request, res: Response) => {
    const sub =
      typeof req.auth?.extra?.sub === "string"
        ? req.auth.extra.sub
        : req.auth?.clientId ?? "user";
    res.json({
      sub,
      name: req.auth?.extra?.name ?? "Splittel User",
      email: req.auth?.extra?.email ?? `${sub}@users.splittel.app`,
      // The address is made up by us, nobody has confirmed it.
      email_verified: false,
    });
  });

  const handleUserHistoryGet = async (req: Request, res: Response) => {
    const sub =
      typeof req.auth?.extra?.sub === "string"
        ? req.auth.extra.sub
        : req.auth!.clientId;
    const email =
      typeof req.auth?.extra?.email === "string"
        ? req.auth.extra.email
        : undefined;
    const name =
      typeof req.auth?.extra?.name === "string"
        ? req.auth.extra.name
        : undefined;

    const bills = await store.getUserHistory(sub);

    let totalSpend = 0;
    const currencyTotals: Record<string, number> = {};
    const contactSet = new Set<string>();

    for (const b of bills) {
      totalSpend += b.grand_total;
      currencyTotals[b.currency] = (currencyTotals[b.currency] ?? 0) + b.grand_total;
      for (const p of b.people) {
        if (!name || p.toLowerCase() !== name.toLowerCase()) {
          contactSet.add(p);
        }
      }
    }

    res.json({
      user: {
        id: sub,
        name: name ?? "Splittel User",
        email: email ?? `${sub}@users.splittel.app`,
      },
      user_id: sub,
      email,
      name,
      count: bills.length,
      bills,
      analytics: {
        total_bills: bills.length,
        total_spend: Number(totalSpend.toFixed(2)),
        currency_breakdown: currencyTotals,
        average_check:
          bills.length > 0
            ? Number((totalSpend / bills.length).toFixed(2))
            : 0,
      },
      contacts: Array.from(contactSet),
    });
  };

  const handleUserHistoryPost = async (req: Request, res: Response) => {
    const sub =
      typeof req.auth?.extra?.sub === "string"
        ? req.auth.extra.sub
        : req.auth!.clientId;
    const { bill_id } = (req.body ?? {}) as { bill_id?: string };
    if (!bill_id) {
      res.status(400).json({ error: "bill_id is required" });
      return;
    }
    const bill = await store.attachBillToUserHistory(bill_id, sub);
    if (!bill) {
      res.status(404).json({ error: "bill_not_found" });
      return;
    }
    res.json({ saved: true, bill });
  };

  app.get("/api/user/history", accountAuth, handleUserHistoryGet);
  app.post("/api/user/history", accountAuth, handleUserHistoryPost);
  app.get("/api/account/history", accountAuth, handleUserHistoryGet);
  app.post("/api/account/history", accountAuth, handleUserHistoryPost);

  app.get(
    "/api/account/payment-profile",
    accountAuth,
    async (req: Request, res: Response) => {
      const sub =
        typeof req.auth?.extra?.sub === "string"
          ? req.auth.extra.sub
          : req.auth!.clientId;
      const profile = await store.getPaymentProfile(sub);
      res.json({
        profile: profile ?? {
          sub,
          sbp_phone: null,
          sbp_bank: null,
          stripe_payment_link: null,
        },
      });
    }
  );

  app.put(
    "/api/account/payment-profile",
    accountAuth,
    async (req: Request, res: Response) => {
      const sub =
        typeof req.auth?.extra?.sub === "string"
          ? req.auth.extra.sub
          : req.auth!.clientId;
      const body = (req.body ?? {}) as {
        display_name?: string;
        sbp_phone?: string;
        sbp_bank?: string;
        stripe_payment_link?: string;
      };
      const saved = await store.savePaymentProfile({
        sub,
        display_name: body.display_name,
        sbp_phone: body.sbp_phone,
        sbp_bank: body.sbp_bank,
        stripe_payment_link: body.stripe_payment_link,
        updated_at: new Date().toISOString(),
      });
      res.json({ saved: true, profile: saved });
    }
  );

  // Crowdsourced Food Price Index & Benchmark Analytics
  app.get("/api/analytics/food-price-index", (req: Request, res: Response) => {
    const rawCurrency = req.query.currency;
    const currencyStr = Array.isArray(rawCurrency)
      ? String(rawCurrency[0] ?? "")
      : typeof rawCurrency === "string"
        ? rawCurrency
        : undefined;

    if (currencyStr && currencyStr.trim().length > 0) {
      const cur = currencyStr.trim().toUpperCase();
      const index = foodPriceTracker.getFoodPriceIndex(cur);
      res.json({
        success: true,
        currency: cur,
        index,
      });
      return;
    }

    res.json({
      success: true,
      indexes: {
        ILS: foodPriceTracker.getFoodPriceIndex("ILS"),
        RUB: foodPriceTracker.getFoodPriceIndex("RUB"),
        USD: foodPriceTracker.getFoodPriceIndex("USD"),
        EUR: foodPriceTracker.getFoodPriceIndex("EUR"),
      },
    });
  });

  // Summary of one transfer from a chat (`GET /pay/:transactionId`)
  app.get("/pay/:transactionId", async (req: Request, res: Response) => {
    const rawId = req.params.transactionId;
    const transactionId = Array.isArray(rawId) ? rawId[0] ?? "" : rawId ?? "";
    const card = await store.getPaymentCard(transactionId);
    const txn = await store.getTransaction(transactionId);

    if (!card && !txn) {
      res.status(404).json({ error: "not_found", transaction_id: transactionId });
      return;
    }

    if (
      req.headers.accept?.includes("application/json") &&
      !req.headers.accept.includes("text/html")
    ) {
      res.json({ payment_card: card, transaction: txn });
      return;
    }

    const debtor = card?.debtor ?? txn?.debtor ?? "Debtor";
    const creditor = card?.creditor ?? txn?.creditor ?? "Creditor";
    const amount = (card?.amount ?? txn?.amount ?? 0).toFixed(2);
    const currency = card?.currency ?? txn?.currency ?? "RUB";
    const status = txn?.status ?? card?.status ?? "PENDING";

    const escapeHtml = (s: string) =>
      s
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");

    res.type("html").send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <title>@Splittel Payment Card — ${escapeHtml(debtor)} to ${escapeHtml(creditor)}</title>
  <style>
    :root { color-scheme: light dark; font-family: system-ui, sans-serif; }
    body { margin: 0; min-height: 100dvh; display: grid; place-items: center; padding: 1.5rem; background: Canvas; color: CanvasText; }
    article { max-width: 24rem; width: 100%; border: 1px solid rgba(148,163,184,0.35); border-radius: 1.25rem; padding: 1.5rem; text-align: center; }
    .amt { font-size: 2rem; font-weight: 800; margin: 0.5rem 0; }
    .links { display: grid; gap: 0.5rem; margin-top: 1rem; }
    .links a { display: block; padding: 0.65rem 1rem; border-radius: 0.75rem; background: #059669; color: #fff; text-decoration: none; font-weight: 600; font-size: 0.875rem; }
    .links a.alt { background: #334155; }
    .qr { margin: 1rem auto; width: 160px; height: 160px; background: #fff; padding: 0.5rem; border-radius: 0.75rem; }
  </style>
</head>
<body>
  <article>
    <div style="font-size:0.75rem;font-weight:700;color:#059669;">@Splittel Payment Card (${escapeHtml(status)})</div>
    <h1 style="font-size:1.15rem;margin:0.5rem 0 0;">${escapeHtml(debtor)} → ${escapeHtml(creditor)}</h1>
    <div class="amt">${escapeHtml(currency)} ${escapeHtml(amount)}</div>
    ${card ? `<div class="qr"><img src="${card.qr_code_data_uri}" alt="QR code" width="160" height="160"></div>` : ""}
    ${
      card?.links.payment_link && /^https:\/\//i.test(card.links.payment_link)
        ? `<div class="links"><a href="${escapeHtml(card.links.payment_link)}" rel="noopener noreferrer">${escapeHtml(new URL(card.links.payment_link).host)}</a></div>`
        : ""
    }
  </article>
</body>
</html>`);
  });

  const budget = new GeminiBudget(
    {
      perDay: appConfig.GEMINI_MAX_PER_DAY,
      perMonth: appConfig.GEMINI_MAX_PER_MONTH,
      perAddress: appConfig.GEMINI_MAX_PER_ADDRESS,
    },
    store.getPgPool(),
    appConfig.NODE_ENV !== "production"
  );
  const gemini = new GeminiReader(appConfig.GEMINI_API_KEY, (address) => budget.take(address));

  // The site, the Android app, the shared bills, privacy policy and terms
  app.use(
    createWebRouter({
      book,
      priceCatalog,
      publicUrl: cleanBaseUrl,
      clientIp: resolveClientIp,
      scanLimiter: runtimeReceiptScanLimiter,
      readReceipt: (photo, currency, address, signal) => readReceipt(photo, currency, gemini, address, signal),
      chatBills: {
        find: async (id) => {
          const board = await store.getBill(id);
          return board && boardToBill(board);
        },
        forget: (id) => store.forgetBill(id),
      },
    })
  );

  // Healthcheck with isolated secret status (never leaks credentials)
  app.get("/health", (_req: Request, res: Response) => {
    res.json({
      status: "ok",
      app: SPLITTEL_APP_NAME,
      handle: SPLITTEL_APP_HANDLE,
      category: SPLITTEL_CATEGORY,
      storage_driver: store.getActiveDriver(),
      postgis_enabled: store.isPostGisEnabled(),
      redis_sync: redisSync.getStatus(),
      receipt_model: appConfig.GEMINI_API_KEY ? "gemini" : "off",
      rate_limit_rpm: appConfig.RATE_LIMIT_MAX_REQUESTS,
      receipt_scan_rate_limit_rpm: appConfig.RECEIPT_SCAN_RATE_LIMIT_MAX,
      jwt_isolated: envReport.jwtSecretIsolated,
      https_enabled: appConfig.HTTPS_ENABLED,
      sessions: transportManager.getActiveSessionCounts(),
      timestamp: new Date().toISOString(),
    });
  });

  app.use(handleErrors);

  const shutdown = async (): Promise<void> => {
    await shutdownOcrWorkers();
    await transportManager.shutdown();
    await redisSync.close();
    await store.close();
  };

  return {
    app,
    store,
    book,
    priceCatalog,
    redisSync,
    oauthProvider,
    transportManager,
    shutdown,
  };
}
