import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MongoClient } from "mongodb";
import { getConfig } from "../src/backend/config.js";

const E2E_DB_NAME = `proofshift_p36_gem_e2e_${randomUUID().replace(/-/g, "").slice(0, 10)}`;
const PORT = 3198;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const DEMO_PWD = "P36LiveGem#2026!";

const cfg = getConfig();
const canRun = Boolean(cfg.mongoUri);

let serverProc: ChildProcess | null = null;
let mongoClient: MongoClient;

async function waitForHealth(url: string, timeoutMs = 20_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/api/v1/health`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error("Next.js server failed to become healthy in time.");
}

function startServer(): Promise<ChildProcess> {
  const proc = spawn(
    process.platform === "win32" ? "npx.cmd" : "npx",
    ["next", "start", "-p", String(PORT), "-H", "127.0.0.1"],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        NODE_ENV: "production",
        ENABLE_DEMO_ENDPOINTS: "true",
        MONGODB_URI: cfg.mongoUri,
        MONGODB_DB_NAME: E2E_DB_NAME,
        GEMINI_API_KEY: cfg.geminiApiKey,
        GEMINI_MODEL: cfg.geminiModel,
        ALLOWED_ORIGINS: BASE_URL,
      },
      stdio: "ignore",
      shell: process.platform === "win32",
    }
  );
  return waitForHealth(BASE_URL).then(() => proc);
}

async function stopServer(proc: ChildProcess | null): Promise<void> {
  if (!proc || proc.killed) return;
  if (process.platform === "win32" && proc.pid) {
    spawn("taskkill", ["/PID", String(proc.pid), "/T", "/F"], { stdio: "ignore" });
  } else {
    proc.kill("SIGTERM");
  }
  await new Promise((r) => setTimeout(r, 500));
}

async function api(
  path: string,
  opts: { method?: string; cookie?: string; body?: unknown } = {}
): Promise<{ status: number; json: Record<string, unknown>; setCookie?: string }> {
  const headers: Record<string, string> = { origin: BASE_URL };
  if (opts.cookie) headers["cookie"] = opts.cookie;
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${BASE_URL}${path}`, {
    method: opts.method ?? "GET",
    headers,
    ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
  });
  const json = (await res.json()) as Record<string, unknown>;
  const sc = res.headers.get("set-cookie");
  return {
    status: res.status,
    json,
    ...(sc ? { setCookie: sc.split(";")[0] } : {}),
  };
}

describe.skipIf(!canRun)("Phase 3.6 — Live Gemini HTTP E2E & Read-Only Purity", () => {
  beforeAll(async () => {
    mongoClient = new MongoClient(cfg.mongoUri);
    await mongoClient.connect();
    serverProc = await startServer();
  }, 30_000);

  afterAll(async () => {
    await stopServer(serverProc);
    if (canRun) {
      await mongoClient.db(E2E_DB_NAME).dropDatabase();
      await mongoClient.close();
    }
  });

  it("verifies AUDITOR read-only GET purity, raw email -> Live Gemini -> validation -> REVIEW_HOLD -> human verify -> MongoDB invalidation", async () => {
    const seed = await api("/api/v1/demo/seed", {
      method: "POST",
      body: { demoPassword: DEMO_PWD },
    });
    expect(seed.status).toBe(201);

    const login = async (email: string) => {
      const r = await api("/api/v1/auth/login", {
        method: "POST",
        body: { email, password: DEMO_PWD },
      });
      expect(r.status).toBe(200);
      return r.setCookie ?? "";
    };

    const auditorCookie = await login("auditor@demo.proofshift.local");
    const analystCookie = await login("analyst@demo.proofshift.local");
    const qualityCookie = await login("quality@demo.proofshift.local");
    const managerCookie = await login("manager@demo.proofshift.local");

    // 1. AUDITOR read-only GET endpoints must NOT mutate state or version
    for (const endpoint of ["deadline", "recommendation", "impact", "voi", "dependency-graph"]) {
      const g = await api(`/api/v1/cases/CASE-ECU-BRK-884/${endpoint}`, { cookie: auditorCookie });
      expect(g.status).toBe(200);
    }
    const afterGets = await api("/api/v1/cases/CASE-ECU-BRK-884", { cookie: auditorCookie });
    const afterGetsData = afterGets.json["data"] as { state: string; version: number };
    expect(afterGetsData.state).toBe("INVESTIGATING");
    expect(afterGetsData.version).toBe(1);

    // 2. ANALYST runs POST /analyze -> AWAITING_APPROVAL
    const analyzed = await api("/api/v1/cases/CASE-ECU-BRK-884/analyze", {
      method: "POST",
      cookie: analystCookie,
      body: {},
    });
    expect(analyzed.status).toBe(200);
    const analyzedData = analyzed.json["data"] as { caseState: string; caseVersion: number };
    expect(analyzedData.caseState).toBe("AWAITING_APPROVAL");

    // 3. MANAGER approves SUP-B
    const approved = await api("/api/v1/cases/CASE-ECU-BRK-884/approve", {
      method: "POST",
      cookie: managerCookie,
      body: {
        supplierId: "SUP-B",
        expectedVersion: analyzedData.caseVersion,
        reason: "Approve verified SUP-B before late email",
      },
    });
    expect(approved.status).toBe(200);
    const approvedData = approved.json["data"] as { state: string; version: number };
    expect(approvedData.state).toBe("APPROVED");

    // 4. ANALYST ingests raw email with useLiveGemini: true
    const rawEmail = [
      "From: dispatch@bharatprecision.example",
      "Subject: Urgent delivery revision – ECU-BRK-884",
      "Bharat Precision Systems confirms allocation of 5,000 units.",
      "Due to severe congestion at Ennore Port, our previously committed delivery lead time of 4 days for ECU-BRK-884 has been revised to 7 days.",
      "The agreed unit price remains ₹650 per unit.",
    ].join("\n");

    const ing = await api("/api/v1/cases/CASE-ECU-BRK-884/evidence/email", {
      method: "POST",
      cookie: analystCookie,
      body: {
        filename: "live-gemini-168h.eml",
        content: rawEmail,
        useLiveGemini: Boolean(cfg.geminiApiKey),
      },
    });
    expect(ing.status).toBe(201);
    const ingData = ing.json["data"] as {
      extractionMode: string;
      createdEvidence: Array<{ id: string; field: string; value: number }>;
    };
    console.log("LIVE_GEMINI_HTTP_E2E_MODE:", ingData.extractionMode);
    if (cfg.geminiApiKey) {
      expect(ingData.extractionMode).toBe("LIVE_GEMINI");
    } else {
      expect(ingData.extractionMode).toBe("OFFLINE_DETERMINISTIC");
    }
    const delEv = ingData.createdEvidence.find((e) => e.field === "deliveryHours");
    expect(delEv?.value).toBe(168);

    // 5. Attempting execution while 168h contradiction is pending MUST return 409 REVIEW_HOLD_CONTRADICTION
    const execBlocked = await api("/api/v1/cases/CASE-ECU-BRK-884/execute", {
      method: "POST",
      cookie: managerCookie,
      body: {
        expectedVersion: approvedData.version,
        reason: "Should block on pending contradiction",
      },
    });
    expect(execBlocked.status).toBe(409);

    // 6. QUALITY_LEAD verifies 168h evidence -> INVALIDATED_REOPENED in MongoDB
    const verified = await api(`/api/v1/cases/CASE-ECU-BRK-884/evidence/${delEv?.id ?? ""}/verify`, {
      method: "POST",
      cookie: qualityCookie,
      body: {
        reason: "Verified Ennore port delay 7 days",
      },
    });
    expect(verified.status).toBe(200);
    const verData = verified.json["data"] as { caseState: string };
    expect(verData.caseState).toBe("INVALIDATED_REOPENED");

    // Verify remaining evidence items from the revised email so no unresolved UNVERIFIED/CONFLICT remains
    for (const extraEv of ingData.createdEvidence) {
      if (extraEv.id === delEv?.id) continue;
      const vExtra = await api(`/api/v1/cases/CASE-ECU-BRK-884/evidence/${extraEv.id}/verify`, {
        method: "POST",
        cookie: qualityCookie,
        body: { reason: `Verified ${extraEv.field} from revised email` },
      });
      expect(vExtra.status).toBe(200);
    }

    // 7. Reanalyze -> AWAITING_APPROVAL
    const reanalyzed = await api("/api/v1/cases/CASE-ECU-BRK-884/analyze", {
      method: "POST",
      cookie: analystCookie,
      body: {},
    });
    expect(reanalyzed.status).toBe(200);
    const reanalyzedData = reanalyzed.json["data"] as { caseState: string; caseVersion: number };
    expect(reanalyzedData.caseState).toBe("AWAITING_APPROVAL");

    // 8. Fresh approval of SUP-B (must reference ONLY latest 168h v2 evidence, NOT superseded 96h v1)
    const freshApprove = await api("/api/v1/cases/CASE-ECU-BRK-884/approve", {
      method: "POST",
      cookie: managerCookie,
      body: {
        supplierId: "SUP-B",
        expectedVersion: reanalyzedData.caseVersion,
        reason: "Fresh approval with revised 168h delivery",
      },
    });
    expect(freshApprove.status).toBe(200);
    const freshApproveData = freshApprove.json["data"] as {
      state: string;
      version: number;
      snapshot: { referencedEvidence: Array<{ id: string; value: number; version: number }> };
    };
    expect(freshApproveData.state).toBe("APPROVED");
    const delRefs = freshApproveData.snapshot.referencedEvidence.filter((e) => e.id.includes("deliveryHours") || e.id === "EV-B-DEL");
    expect(delRefs.length).toBe(1);
    expect(delRefs[0]?.value).toBe(168);

    // 9. Simulated execution succeeds with fresh snapshot
    const executed = await api("/api/v1/cases/CASE-ECU-BRK-884/execute", {
      method: "POST",
      cookie: managerCookie,
      body: {
        expectedVersion: freshApproveData.version,
        reason: "Execute fresh approved recovery plan",
      },
    });
    expect(executed.status).toBe(200);
    expect((executed.json["data"] as { state: string }).state).toBe("EXECUTED");

    // 10. Verify approval history: old snapshot is INVALIDATED, new snapshot is ACTIVE
    const hist = await api("/api/v1/cases/CASE-ECU-BRK-884/approval-history", {
      cookie: auditorCookie,
    });
    expect(hist.status).toBe(200);
    const snaps = (hist.json["data"] as { snapshots: Array<{ status: string }> }).snapshots;
    expect(snaps.some((s) => s.status === "INVALIDATED")).toBe(true);
    expect(snaps.some((s) => s.status === "ACTIVE")).toBe(true);

    // 11. Independent offline fallback verification
    const offlineIng = await api("/api/v1/cases/CASE-ECU-BRK-884/evidence/email", {
      method: "POST",
      cookie: analystCookie,
      body: {
        filename: "offline-fallback.eml",
        content: "South India Auto Systems ECU-BRK-884: We cannot yet confirm allocation of 4,000 units.",
        useLiveGemini: false,
      },
    });
    expect(offlineIng.status).toBe(201);
    expect((offlineIng.json["data"] as { extractionMode: string }).extractionMode).toBe(
      "OFFLINE_DETERMINISTIC"
    );
  }, 60_000);
});
