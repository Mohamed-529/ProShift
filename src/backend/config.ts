import fs from "node:fs";
import path from "node:path";

let envLoaded = false;

export function loadLocalEnv(): void {
  if (envLoaded) return;
  envLoaded = true;
  for (const filename of [".env.local", ".env"]) {
    const fullPath = path.resolve(/*turbopackIgnore: true*/ process.cwd(), filename);
    if (!fs.existsSync(fullPath)) continue;
    const raw = fs.readFileSync(fullPath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
      if (!(key in process.env) || !process.env[key]) {
        process.env[key] = val;
      }
    }
  }
}

export interface AppConfig {
  readonly nodeEnv: string;
  readonly isProd: boolean;
  readonly mongoUri: string;
  readonly dbName: string;
  readonly geminiApiKey: string;
  readonly geminiModel: string;
  readonly geminiFallbackModel: string;
  readonly sessionTtlHours: number;
  readonly demoEnabled: boolean;
  readonly allowedOrigins: readonly string[];
  readonly maxUploadBytes: number;
  readonly erpSandboxEnabled: boolean;
  readonly erpSandboxUrl: string;
  readonly erpWebhookSecret: string;
}

export function getConfig(overrides?: Partial<Record<string, string>>): AppConfig {
  loadLocalEnv();
  const env: Record<string, string | undefined> = { ...process.env, ...overrides };
  const nodeEnv = env["NODE_ENV"] ?? "development";
  const isProd = nodeEnv === "production";
  const mongoUri = env["MONGODB_URI"] ?? "";
  const dbName = env["MONGODB_DB_NAME"] ?? "proofshift";
  const geminiApiKey = env["GEMINI_API_KEY"] ?? "";
  const geminiModel = env["GEMINI_MODEL"] ?? "gemini-3.5-flash-lite";
  const geminiFallbackModel = env["GEMINI_FALLBACK_MODEL"] ?? "";
  const sessionTtlHours = Number(env["SESSION_TTL_HOURS"] ?? "12");
  const demoEnabled = env["ENABLE_DEMO_ENDPOINTS"] === "true" || !isProd;
  const originsRaw = env["ALLOWED_ORIGINS"] ?? "http://localhost:3000,http://127.0.0.1:3000";
  const erpSandboxEnabled = env["ERP_SANDBOX_ENABLED"] === "true";
  const erpSandboxUrl = env["ERP_SANDBOX_URL"] ?? "";
  const erpWebhookSecret = env["ERP_WEBHOOK_SECRET"] ?? "";
  const allowedOrigins = originsRaw
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);

  return {
    nodeEnv,
    isProd,
    mongoUri,
    dbName,
    geminiApiKey,
    geminiModel,
    geminiFallbackModel,
    sessionTtlHours: Number.isFinite(sessionTtlHours) && sessionTtlHours > 0 ? sessionTtlHours : 12,
    demoEnabled,
    allowedOrigins,
    maxUploadBytes: 2 * 1024 * 1024, // 2 MB strict upload limit
    erpSandboxEnabled,
    erpSandboxUrl,
    erpWebhookSecret,
  };
}
