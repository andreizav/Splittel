import { randomBytes } from "node:crypto";
import { z } from "zod";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Minimal zero-dependency .env loader so the server works seamlessly
 * whether launched via node, tsx, Docker, Railway, or Cloud Run.
 */
function loadDotEnvIfPresent(): void {
  const envPath = resolve(process.cwd(), ".env");
  if (!existsSync(envPath)) return;
  const raw = readFileSync(envPath, "utf-8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIndex = trimmed.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    const val = trimmed.slice(eqIndex + 1).trim().replace(/^['"]|['"]$/g, "");
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadDotEnvIfPresent();

const booleanString = (defaultVal: boolean) =>
  z
    .string()
    .optional()
    .transform((v) => {
      if (v === undefined || v === "") return defaultVal;
      return ["true", "1", "yes", "on"].includes(v.toLowerCase());
    });

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().default("0.0.0.0"),
  PORT: z.coerce.number().int().positive().default(3443),
  HTTPS_ENABLED: booleanString(true),
  TRUST_PROXY: booleanString(true),
  PUBLIC_BASE_URL: z.string().url().default("https://localhost:3443"),
  TLS_CERT_PATH: z.string().default("./certs/localhost-cert.pem"),
  TLS_KEY_PATH: z.string().default("./certs/localhost-key.pem"),

  // OrbStack Local Infrastructure Defaults (PostgreSQL + PostGIS, Redis, Qdrant)
  DATABASE_URL: z
    .string()
    .regex(
      /^postgres(?:ql)?:\/\/.+/i,
      "DATABASE_URL must be a valid PostgreSQL connection string"
    )
    .default("postgresql://postgres:postgrespassword@localhost:5432/splittel"),
  REDIS_URL: z
    .string()
    .regex(
      /^rediss?:\/\/.+/i,
      "REDIS_URL must be a valid Redis connection string"
    )
    .default("redis://localhost:6379"),
  STORAGE_DRIVER: z.enum(["auto", "postgres", "memory"]).default("auto"),

  // Reads receipts; without it the server falls back to local OCR
  GEMINI_API_KEY: z.string().optional().default(""),

  // Security & Rate Limiting
  /** Signs access tokens of linked accounts. Without it every start makes a new random one. */
  JWT_SECRET: z.string().min(16, "JWT_SECRET must be at least 16 characters"),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().default(60),
  RECEIPT_SCAN_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(5),

  // OAuth 2.1 Resource & Authorization Server Settings
  OAUTH_ISSUER_URL: z.string().url().default("https://localhost:3443"),
  OAUTH_AUDIENCE: z.string().default("https://localhost:3443/mcp"),
  OAUTH_JWKS_URI: z.string().optional().default(""),
  OAUTH_ENFORCE_ON_ALL_MCP: booleanString(false),
});

export type AppConfig = z.infer<typeof EnvSchema>;

/** Was published in this repository, so it protects nothing. */
const PUBLIC_SECRET = "splittel-prod-grade-hmac-sha256-signing-key-2026";

export interface StartupEnvValidationReport {
  geminiVisionConfigured: boolean;
  jwtSecretIsolated: boolean;
  warnings: string[];
}

/** Notes for the log at startup. Never contains the values themselves. */
export function validateStartupEnv(
  appConfig: AppConfig,
  env: NodeJS.ProcessEnv = process.env
): StartupEnvValidationReport {
  const warnings: string[] = [];
  const geminiVisionConfigured = Boolean(appConfig.GEMINI_API_KEY.trim());
  if (!geminiVisionConfigured) {
    warnings.push("GEMINI_API_KEY not set: receipts are read by local OCR only, which is weaker.");
  }
  const given = env.JWT_SECRET || env.OAUTH_JWT_SECRET;
  if (!given || given === PUBLIC_SECRET) {
    warnings.push(
      "JWT_SECRET not set: a random one is used, linked accounts must sign in again after a restart."
    );
  }
  return {
    geminiVisionConfigured,
    jwtSecretIsolated: appConfig.JWT_SECRET !== PUBLIC_SECRET,
    warnings,
  };
}

export function loadConfig(overrides: Partial<Record<string, string>> = {}): AppConfig {
  const merged: Record<string, string | undefined> = {
    ...process.env,
    ...overrides,
  };

  // Support GOOGLE_API_KEY alias for GEMINI_API_KEY
  if (!merged.GEMINI_API_KEY && merged.GOOGLE_API_KEY) {
    merged.GEMINI_API_KEY = merged.GOOGLE_API_KEY;
  }

  merged.JWT_SECRET ||= merged.OAUTH_JWT_SECRET;
  if (!merged.JWT_SECRET || merged.JWT_SECRET === PUBLIC_SECRET) {
    merged.JWT_SECRET = randomBytes(32).toString("hex");
  }

  // Auto-detect cloud platform HTTPS URL on Railway / Render when PUBLIC_BASE_URL is not explicitly set
  if (!merged.PUBLIC_BASE_URL) {
    if (merged.RENDER_EXTERNAL_URL) {
      merged.PUBLIC_BASE_URL = merged.RENDER_EXTERNAL_URL.replace(/\/+$/, "");
    } else if (merged.RAILWAY_PUBLIC_DOMAIN) {
      merged.PUBLIC_BASE_URL = `https://${merged.RAILWAY_PUBLIC_DOMAIN.replace(/^https?:\/\//, "").replace(/\/+$/, "")}`;
    }
  }

  if (merged.PUBLIC_BASE_URL) {
    const cleanPublic = merged.PUBLIC_BASE_URL.replace(/\/+$/, "");
    if (!merged.OAUTH_ISSUER_URL) {
      merged.OAUTH_ISSUER_URL = cleanPublic;
    }
    if (!merged.OAUTH_AUDIENCE) {
      merged.OAUTH_AUDIENCE = `${cleanPublic}/mcp`;
    }
  }

  if (merged.NODE_ENV === "production" && !merged.DATABASE_URL?.trim()) {
    throw new Error("Startup validation failed: DATABASE_URL is required in production");
  }

  return EnvSchema.parse(merged);
}

export const config: AppConfig = loadConfig();
