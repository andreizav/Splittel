import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Bill } from "../core/bill.js";
import { pickLanguage, type Language } from "./language.js";

const here = dirname(fileURLToPath(import.meta.url));

/** `scripts/build-web.mjs` puts the ready page parts here. */
export const ASSETS_DIR =
  [resolve(here, "../web-assets"), resolve(process.cwd(), "dist/web-assets")].find((dir) =>
    existsSync(resolve(dir, "app.js"))
  ) ?? resolve(process.cwd(), "dist/web-assets");

function asset(name: string): string {
  const file = resolve(ASSETS_DIR, name);
  if (!existsSync(file)) throw new Error(`No ${name}: run "pnpm run build:web" first`);
  return readFileSync(file, "utf-8");
}

let parts: { js: string; css: string; hash: string } | undefined;
function pageParts(): { js: string; css: string; hash: string } {
  // During development the page is rebuilt while the server runs.
  if (!parts || process.env.NODE_ENV !== "production") {
    const js = asset("app.js").trim();
    parts = {
      js,
      css: asset("app.css").trim(),
      hash: createHash("sha256").update(js).digest("base64"),
    };
  }
  return parts;
}

/** The only script that may run on the page, for the Content-Security-Policy header. */
export function pageScriptHash(): string {
  return `'sha256-${pageParts().hash}'`;
}

export interface PageOptions {
  bill?: Bill | null;
  /** The link points to a bill that does not exist any more. */
  missing?: boolean;
  /** Absolute address of the API; only for the widget inside a chat, where the page has no own address. */
  apiBase?: string;
  publicUrl: string;
  theme?: "light" | "dark";
}

const PREVIEW: Record<Language, { title: string; text: string }> = {
  en: {
    title: "Split the bill",
    text: "Open the link and mark what you had. No sign-up, no app needed.",
  },
  he: { title: "מתחלקים בחשבון", text: "פותחים את הקישור ומסמנים מה הזמנתם. בלי הרשמה ובלי להתקין." },
  ru: {
    title: "Делим счёт",
    text: "Откройте ссылку и отметьте, что вы заказывали. Без регистрации и установки.",
  },
};

const escapeHtml = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const json = (data: unknown): string => JSON.stringify(data).replace(/</g, "\\u003c");

/** One self-contained page: the site, the Android app and the widget in a chat are the same thing. */
export function renderPage(options: PageOptions): string {
  const { js, css } = pageParts();
  const base = options.publicUrl.replace(/\/+$/, "");
  const lang = pickLanguage(options.bill?.lang);
  const preview = PREVIEW[lang];
  const title = options.bill?.title ? `${options.bill.title} · Splittel` : "Splittel";
  const boot = {
    bill: options.bill ?? null,
    ...(options.missing ? { missing: true } : {}),
    ...(options.apiBase ? { apiBase: options.apiBase.replace(/\/+$/, "") } : {}),
  };
  return `<!DOCTYPE html>
<html lang="${lang}"${options.theme ? ` data-theme="${options.theme}"` : ""}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#f3f6f4" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#0f1513" media="(prefers-color-scheme: dark)">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(preview.text)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Splittel">
<meta property="og:title" content="${escapeHtml(options.bill?.title ? `${preview.title}: ${options.bill.title}` : preview.title)}">
<meta property="og:description" content="${escapeHtml(preview.text)}">
<meta property="og:image" content="${escapeHtml(base)}/icons/preview.png">
<link rel="manifest" href="${options.apiBase ? `${escapeHtml(base)}` : ""}/manifest.webmanifest">
<link rel="icon" href="${options.apiBase ? `${escapeHtml(base)}` : ""}/icons/icon-192.png" type="image/png">
<link rel="apple-touch-icon" href="${options.apiBase ? `${escapeHtml(base)}` : ""}/icons/icon-192.png">
<style>${css}</style>
</head>
<body>
<div id="app"></div>
<noscript>Splittel needs JavaScript.</noscript>
<script type="application/json" id="boot">${json(boot)}</script>
<script>${js}</script>
</body>
</html>`;
}
