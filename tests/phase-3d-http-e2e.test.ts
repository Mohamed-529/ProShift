import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MongoClient } from "mongodb";
import { getConfig } from "../src/backend/config.js";

const E2E_DB_NAME = `proofshift_e2e_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
const PORT = 3199;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const DEMO_PWD = "E2ePass#2026!";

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
  const cfg = getConfig();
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

function extractCookie(res: Response): string {
  const setCookie = res.headers.get("set-cookie") ?? "";
  return setCookie.split(";")[0] ?? "";
}

describe("Phase 3D.3 — Real HTTP End-to-End Workflow & Server Restart Persistence", () => {
  beforeAll(async () => {
    const cfg = getConfig();
    mongoClient = new MongoClient(cfg.mongoUri, { serverSelectionTimeoutMS: 8000 });
    await mongoClient.connect();
    serverProc = await startServer();
  }, 40_000);

  afterAll(async () => {
    await stopServer(serverProc);
    await mongoClient.db(E2E_DB_NAME).dropDatabase();
    const list = await mongoClient.db("admin").admin().listDatabases();
    expect(list.databases.some((d) => d.name === E2E_DB_NAME)).toBe(false);
    await mongoClient.close();
  }, 25_000);

  it("executes all 22 real HTTP workflow steps + server restart persistence", async () => {
    // 1. Health & Ready
    const health = await fetch(`${BASE_URL}/api/v1/health`);
    expect(health.status).toBe(200);
    const ready = await fetch(`${BASE_URL}/api/v1/ready`);
    expect(ready.status).toBe(200);

    // 2. Seed synthetic Chennai demo scenario
    const seedRes = await fetch(`${BASE_URL}/api/v1/demo/seed`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ orgId: "ORG-E2E", demoPassword: DEMO_PWD }),
    });
    expect(seedRes.status).toBe(201);

    // 3. Authenticate Manager, Quality Lead, and Analyst
    const loginMgr = await fetch(`${BASE_URL}/api/v1/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "manager@org-e2e.demo.proofshift.local", password: DEMO_PWD }),
    });
    expect(loginMgr.status).toBe(200);
    const mgrCookie = extractCookie(loginMgr);

    const loginQl = await fetch(`${BASE_URL}/api/v1/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "quality@org-e2e.demo.proofshift.local", password: DEMO_PWD }),
    });
    const qlCookie = extractCookie(loginQl);

    const loginAn = await fetch(`${BASE_URL}/api/v1/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "analyst@org-e2e.demo.proofshift.local", password: DEMO_PWD }),
    });
    const anCookie = extractCookie(loginAn);

    const meRes = await fetch(`${BASE_URL}/api/v1/auth/me`, { headers: { cookie: mgrCookie } });
    expect(meRes.status).toBe(200);

    // 4-8. Analyze -> verify 120h stockout, 18h deadline, SUP-C VoI 690000, SUP-A VoI 360000
    const analyzeRes = await fetch(`${BASE_URL}/api/v1/cases/CASE-ECU-BRK-884/analyze`, {
      method: "POST",
      headers: { cookie: mgrCookie, "content-type": "application/json" },
      body: JSON.stringify({ elapsedHours: 0 }),
    });
    expect(analyzeRes.status).toBe(200);
    const analyzeJson = (await analyzeRes.json()) as {
      data: {
        caseVersion: number;
        inventoryRunway: { coverageHours: string };
        deadline: { totalDecisionWindowHours: string };
        voi: { rankedRequests: Array<{ supplierId: string; netVoI: string }> };
      };
    };
    expect(analyzeJson.data.inventoryRunway.coverageHours).toBe("120");
    expect(analyzeJson.data.deadline.totalDecisionWindowHours).toBe("18");
    expect(analyzeJson.data.voi.rankedRequests[0]?.supplierId).toBe("SUP-C");
    expect(analyzeJson.data.voi.rankedRequests[0]?.netVoI).toBe("690000.00");
    expect(analyzeJson.data.voi.rankedRequests[1]?.netVoI).toBe("360000.00");

    // 9. Targeted evidence request draft
    const reqDraft = await fetch(`${BASE_URL}/api/v1/cases/CASE-ECU-BRK-884/evidence-request`, {
      method: "POST",
      headers: { cookie: mgrCookie, "content-type": "application/json" },
      body: JSON.stringify({ language: "EN" }),
    });
    expect(reqDraft.status).toBe(200);

    // Negative RBAC: Analyst cannot approve (403)
    const anApprove = await fetch(`${BASE_URL}/api/v1/cases/CASE-ECU-BRK-884/approve`, {
      method: "POST",
      headers: { cookie: anCookie, "content-type": "application/json" },
      body: JSON.stringify({
        supplierId: "SUP-B",
        expectedVersion: analyzeJson.data.caseVersion,
        reason: "Unauthorized analyst",
      }),
    });
    expect(anApprove.status).toBe(403);

    // 10-11. Manager approves SUP-B -> immutable snapshot persisted
    const appRes = await fetch(`${BASE_URL}/api/v1/cases/CASE-ECU-BRK-884/approve`, {
      method: "POST",
      headers: { cookie: mgrCookie, "content-type": "application/json" },
      body: JSON.stringify({
        supplierId: "SUP-B",
        expectedVersion: analyzeJson.data.caseVersion,
        reason: "Approve verified fallback SUP-B",
        idempotencyKey: "e2e-approve-1",
      }),
    });
    expect(appRes.status).toBe(200);
    const appJson = (await appRes.json()) as { data: { state: string } };
    expect(appJson.data.state).toBe("APPROVED");

    // 12-14. Submit raw supplier email revising 4 -> 7 days -> creates hold (not yet invalidated)
    const emailRes = await fetch(`${BASE_URL}/api/v1/cases/CASE-ECU-BRK-884/evidence/email`, {
      method: "POST",
      headers: { cookie: anCookie, "content-type": "application/json" },
      body: JSON.stringify({
        filename: "ennore-delay.eml",
        content:
          "Subject: Urgent delivery revision – ECU-BRK-884\nFrom: Bharat Precision Systems\nDue to severe congestion at Ennore Port, our previously committed delivery lead time of 4 days for ECU-BRK-884 has been revised to 7 days.\nWe confirm the allocation of 5,000 units for your order.\nThe agreed unit price remains ₹650 per unit.",
        useLiveGemini: false,
        elapsedHours: 2,
        timestampIso: "2026-12-21T02:00:00.000Z",
      }),
    });
    expect(emailRes.status).toBe(201);
    const emailJson = (await emailRes.json()) as {
      data: { createdEvidence: Array<{ id: string; field: string; status: string }> };
    };
    const delEv = emailJson.data.createdEvidence.find((e) => e.field === "deliveryHours");
    expect(delEv).toBeDefined();
    if (!delEv) return;

    // 15-18. Quality lead verifies -> INVALIDATED_REOPENED + immediate impact
    const verifyRes = await fetch(
      `${BASE_URL}/api/v1/cases/CASE-ECU-BRK-884/evidence/${delEv.id}/verify`,
      {
        method: "POST",
        headers: { cookie: qlCookie, "content-type": "application/json" },
        body: JSON.stringify({
          reason: "Verified Ennore Port revision",
          elapsedHours: 2,
          timestampIso: "2026-12-21T02:00:00.000Z",
          idempotencyKey: "e2e-verify-1",
        }),
      }
    );
    expect(verifyRes.status).toBe(200);
    const verifyJson = (await verifyRes.json()) as {
      data: {
        revalidationStatus: string;
        caseState: string;
        recalculatedImpact: {
          arrivalHours: string;
          downtimeHours: string;
          shortageUnits: number;
          downtimeCost: string;
          totalActualLoss: string;
          revenueExposure: string;
        };
      };
    };
    expect(verifyJson.data.revalidationStatus).toBe("INVALIDATED_REOPENED");
    expect(verifyJson.data.caseState).toBe("INVALIDATED_REOPENED");
    expect(verifyJson.data.recalculatedImpact.arrivalHours).toBe("170");
    expect(verifyJson.data.recalculatedImpact.downtimeHours).toBe("50");
    expect(verifyJson.data.recalculatedImpact.shortageUnits).toBe(2083);
    expect(verifyJson.data.recalculatedImpact.downtimeCost).toBe("2500000.00");
    expect(verifyJson.data.recalculatedImpact.totalActualLoss).toBe("5750000.00");
    expect(verifyJson.data.recalculatedImpact.revenueExposure).toBe("31245000.00");

    // 19. Check separate recovery projection with fresh 2h approval (172h, 52h, ₹5,850,000)
    const impactRes = await fetch(
      `${BASE_URL}/api/v1/cases/CASE-ECU-BRK-884/impact?elapsedHours=2`,
      { headers: { cookie: mgrCookie } }
    );
    expect(impactRes.status).toBe(200);
    const impactJson = (await impactRes.json()) as {
      data: {
        impacts: Array<{
          supplierId: string;
          withFreshApproval: { arrivalHours: string; downtimeHours: string; totalActualLoss: string };
        }>;
      };
    };
    const supBImpact = impactJson.data.impacts.find((i) => i.supplierId === "SUP-B");
    expect(supBImpact?.withFreshApproval.arrivalHours).toBe("172");
    expect(supBImpact?.withFreshApproval.downtimeHours).toBe("52");
    expect(supBImpact?.withFreshApproval.totalActualLoss).toBe("5850000.00");

    // 20-21. Dependency graph & audit timeline
    const graphRes = await fetch(
      `${BASE_URL}/api/v1/cases/CASE-ECU-BRK-884/dependency-graph`,
      { headers: { cookie: mgrCookie } }
    );
    expect(graphRes.status).toBe(200);
    const timelineRes = await fetch(
      `${BASE_URL}/api/v1/cases/CASE-ECU-BRK-884/timeline`,
      { headers: { cookie: mgrCookie } }
    );
    expect(timelineRes.status).toBe(200);

    // 22. Restart Next.js server & verify persisted state + session across restart!
    await stopServer(serverProc);
    serverProc = await startServer();

    const afterRestart = await fetch(`${BASE_URL}/api/v1/cases/CASE-ECU-BRK-884`, {
      headers: { cookie: mgrCookie },
    });
    expect(afterRestart.status).toBe(200);
    const restartedJson = (await afterRestart.json()) as { data: { state: string } };
    expect(restartedJson.data.state).toBe("INVALIDATED_REOPENED");
  }, 90_000);
});
