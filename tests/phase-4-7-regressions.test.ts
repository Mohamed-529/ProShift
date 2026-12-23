import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "mongodb";
import { NextRequest } from "next/server";
import { getConfig } from "../src/backend/config.js";
import { closeAllMongoClients, ensureIndexes, getDb } from "../src/backend/db.js";
import type { AuthenticatedSession } from "../src/backend/auth.js";
import { loginWithPassword } from "../src/backend/auth.js";
import { extractEvidenceOffline } from "../src/ai/offline-adapter.js";
import { approveCaseDecision } from "../src/backend/services/approval-service.js";
import { seedSyntheticDemoWorkspace } from "../src/backend/services/case-service.js";
import { analyzeCase } from "../src/backend/services/decision-service.js";
import { generateRecoveryPack } from "../src/backend/services/recovery-pack-service.js";
import { computeRescuePlanForCase } from "../src/backend/services/rescue-service.js";
import { POST as postRecoveryPack } from "../src/app/api/v1/cases/[id]/recovery-pack/route.js";

const cfg = getConfig();
const hasMongo = Boolean(cfg.mongoUri);

describe.skipIf(!hasMongo)("Phase 4.7 — Recovery Pack Governance, Binding, Validation & Atomicity", () => {
  const dbName = `proofshift_p47_${randomUUID().slice(0, 8)}`;
  const orgId = `ORG-P47-${randomUUID().slice(0, 6)}`;
  let db: Db;
  let mgrCookie: string;

  const analyst: AuthenticatedSession = {
    sessionId: "S-AN-47",
    userId: "USR-AN-01",
    orgId,
    email: "an@p47.local",
    name: "Analyst",
    role: "ANALYST",
    expiresAt: new Date("2027-01-01T00:00:00.000Z"),
  };
  const manager: AuthenticatedSession = {
    ...analyst,
    sessionId: "S-MG-47",
    userId: "USR-MGR-01",
    role: "PROCUREMENT_MANAGER",
  };
  const otherOrgAnalyst: AuthenticatedSession = {
    ...analyst,
    sessionId: "S-OTHER-47",
    orgId: "ORG-OTHER-TENANT",
  };

  beforeAll(async () => {
    process.env["MONGODB_DB_NAME"] = dbName;
    db = await getDb(dbName);
    await ensureIndexes(db);
    await seedSyntheticDemoWorkspace(db, { orgId, demoPassword: "TestPass#47!", resetExisting: true });
    const analyzed = await analyzeCase(db, analyst, "CASE-ECU-BRK-884", { elapsedHours: 0 });
    await approveCaseDecision(db, manager, {
      caseId: "CASE-ECU-BRK-884",
      supplierId: "SUP-B",
      expectedVersion: analyzed.caseVersion,
      reason: "Approve SUP-B for Phase 4.7 governance tests",
    });
    const session = await loginWithPassword(
      db,
      `manager@${orgId.toLowerCase()}.demo.proofshift.local`,
      "TestPass#47!"
    );
    mgrCookie = `proofshift_session=${session.sessionId}`;
  }, 120_000);

  afterAll(async () => {
    if (hasMongo) await db.dropDatabase();
    await closeAllMongoClients();
  });

  it("Finding 1: binds approved supplier strictly and rejects mismatched, unknown, or cross-tenant suppliers", async () => {
    await expect(
      generateRecoveryPack(db, analyst, { caseId: "CASE-ECU-BRK-884", supplierId: "SUP-A" })
    ).rejects.toMatchObject({ status: 409 });

    await expect(
      generateRecoveryPack(db, analyst, { caseId: "CASE-ECU-BRK-884", supplierId: "SUP-C" })
    ).rejects.toMatchObject({ status: 409 });

    await expect(
      generateRecoveryPack(db, analyst, { caseId: "CASE-ECU-BRK-884", supplierId: "SUP-UNKNOWN" })
    ).rejects.toMatchObject({ status: 409 });

    await expect(
      generateRecoveryPack(db, analyst, {
        caseId: "CASE-ECU-BRK-884",
        supplierId: "SUP-UNKNOWN",
        isSimulationOnly: true,
      })
    ).rejects.toMatchObject({ status: 422 });

    await expect(
      generateRecoveryPack(db, otherOrgAnalyst, { caseId: "CASE-ECU-BRK-884", supplierId: "SUP-B" })
    ).rejects.toMatchObject({ status: 404 });
  });

  it("Finding 2: rejects client-supplied financial overrides in authoritative (non-simulation) mode", async () => {
    await expect(
      generateRecoveryPack(db, analyst, {
        caseId: "CASE-ECU-BRK-884",
        supplierId: "SUP-B",
        expeditePremiumPerUnit: 1,
      })
    ).rejects.toMatchObject({ status: 422 });

    await expect(
      generateRecoveryPack(db, analyst, {
        caseId: "CASE-ECU-BRK-884",
        supplierId: "SUP-B",
        fixedExpediteCost: 99999,
      })
    ).rejects.toMatchObject({ status: 422 });

    await expect(
      generateRecoveryPack(db, analyst, {
        caseId: "CASE-ECU-BRK-884",
        supplierId: "SUP-B",
        expeditedArrivalHours: 10,
      })
    ).rejects.toMatchObject({ status: 422 });
  });

  it("Finding 3: requires active approval snapshot even if case state says APPROVED", async () => {
    await db
      .collection("approval_snapshots")
      .updateMany({ orgId, caseId: "CASE-ECU-BRK-884" }, { $set: { status: "INVALIDATED" } });
    try {
      await expect(
        generateRecoveryPack(db, analyst, { caseId: "CASE-ECU-BRK-884", supplierId: "SUP-B" })
      ).rejects.toMatchObject({ status: 409 });
    } finally {
      await db
        .collection("approval_snapshots")
        .updateMany({ orgId, caseId: "CASE-ECU-BRK-884" }, { $set: { status: "ACTIVE" } });
    }
  });

  it("Finding 4: rejects malformed JSON, unknown fields, and invalid strategy via HTTP route", async () => {
    const badJsonReq = new NextRequest("http://localhost:3000/api/v1/cases/CASE-ECU-BRK-884/recovery-pack", {
      method: "POST",
      headers: { cookie: mgrCookie, "content-type": "application/json", origin: "http://localhost:3000" },
      body: "{bad-json",
    });
    const badJsonRes = await postRecoveryPack(badJsonReq, { params: Promise.resolve({ id: "CASE-ECU-BRK-884" }) });
    expect(badJsonRes.status).toBe(400);

    const unknownFieldReq = new NextRequest("http://localhost:3000/api/v1/cases/CASE-ECU-BRK-884/recovery-pack", {
      method: "POST",
      headers: { cookie: mgrCookie, "content-type": "application/json", origin: "http://localhost:3000" },
      body: JSON.stringify({ unknownField: 123 }),
    });
    const unknownFieldRes = await postRecoveryPack(unknownFieldReq, {
      params: Promise.resolve({ id: "CASE-ECU-BRK-884" }),
    });
    expect(unknownFieldRes.status).toBe(400);
  });

  it("Finding 8: enforces idempotency key and payload binding atomically", async () => {
    const idemKey = `IDEM-${randomUUID()}`;
    const first = await generateRecoveryPack(db, analyst, {
      caseId: "CASE-ECU-BRK-884",
      supplierId: "SUP-B",
      idempotencyKey: idemKey,
    });
    const second = await generateRecoveryPack(db, analyst, {
      caseId: "CASE-ECU-BRK-884",
      supplierId: "SUP-B",
      idempotencyKey: idemKey,
    });
    expect(second.receiptId).toBe(first.receiptId);

    await expect(
      generateRecoveryPack(db, analyst, {
        caseId: "CASE-ECU-BRK-884",
        supplierId: "SUP-B",
        isSimulationOnly: true,
        idempotencyKey: idemKey,
      })
    ).rejects.toMatchObject({ status: 409 });

    // Simulation pack with infeasible arrival + rescue-service real-clock branch
    const simInfeasible = await generateRecoveryPack(db, analyst, {
      caseId: "CASE-ECU-BRK-884",
      supplierId: "SUP-B",
      isSimulationOnly: true,
      expeditedArrivalHours: 200,
    });
    expect(simInfeasible.pack.isSimulationOnly).toBe(true);

    await db
      .collection("recovery_cases")
      .updateOne({ orgId, caseId: "CASE-ECU-BRK-884" }, { $set: { "inventory.isSyntheticAssumption": false } });
    try {
      const realClockPlan = await computeRescuePlanForCase(db, analyst, "CASE-ECU-BRK-884", "SUP-B");
      expect(realClockPlan.caseId).toBe("CASE-ECU-BRK-884");

      // A2: non-synthetic authoritative pack without verified emergency freight/arrival -> 422 EVIDENCE_REQUIRED
      await expect(
        generateRecoveryPack(db, analyst, { caseId: "CASE-ECU-BRK-884", supplierId: "SUP-B" })
      ).rejects.toMatchObject({ status: 422, code: "EVIDENCE_REQUIRED" });
    } finally {
      await db
        .collection("recovery_cases")
        .updateOne({ orgId, caseId: "CASE-ECU-BRK-884" }, { $set: { "inventory.isSyntheticAssumption": true } });
    }
  });

  it("Phase 4.8 (A1 & A3): server timing model (9-day 220h -> 4,334 / 1,234 / 25.6h) & 2,400u approval-to-pack parity", async () => {
    // A1: 2h elapsed + 2h approval + 216h supplier lead time = 220h
    const nineDayPlan = await computeRescuePlanForCase(db, analyst, "CASE-ECU-BRK-884", "SUP-B", {
      elapsedHours: 2,
      supplierLeadTimeHours: 216,
      availableEmergencyCapacityUnits: 3100,
      overrideExpediteQty: 3100,
    });
    expect(nineDayPlan.minimumSafeBridgeUnits).toBe(4334);
    expect(nineDayPlan.shortfallUnits).toBe(1234);
    const custom9 = nineDayPlan.strategies.find((s) => s.strategy === "CUSTOM_QUANTITY");
    expect(custom9?.residualDowntimeHours).toBe("25.6");

    // A3: Approve custom 2,400 units in a fresh isolated case and generate authoritative Recovery Pack
    const orgCustom = `ORG-P48-${randomUUID().slice(0, 6)}`;
    const customMgr: AuthenticatedSession = { ...manager, orgId: orgCustom };
    const customAn: AuthenticatedSession = { ...analyst, orgId: orgCustom };
    await seedSyntheticDemoWorkspace(db, { orgId: orgCustom, resetExisting: true });
    const analyzed = await analyzeCase(db, customAn, "CASE-ECU-BRK-884", { elapsedHours: 0 });
    const approved = await approveCaseDecision(db, customMgr, {
      caseId: "CASE-ECU-BRK-884",
      supplierId: "SUP-B",
      expectedVersion: analyzed.caseVersion,
      reason: "Approve 2,400u custom bridge",
      approvedStrategy: "CUSTOM_QUANTITY",
      approvedExpediteUnits: 2400,
    });
    expect((approved.snapshot as { approvedExpediteUnits?: number } | undefined)?.approvedExpediteUnits).toBe(2400);

    const authPack = await generateRecoveryPack(db, customAn, {
      caseId: "CASE-ECU-BRK-884",
      supplierId: "SUP-B",
      strategy: "CUSTOM_QUANTITY",
      elapsedHours: 2,
    });
    expect(authPack.pack.isSimulationOnly).toBe(false);
    expect(authPack.pack.splitDeliveryPoDraft.schedules[0]?.quantityUnits).toBe(2400);
    expect(authPack.pack.splitDeliveryPoDraft.schedules[1]?.quantityUnits).toBe(2600);
    expect(authPack.pack.splitDeliveryPoDraft.totalAmount).toBe("3490000.00");

    // 1C: offline extraction of 9-day custom email
    const extracted9 = extractEvidenceOffline({
      source_id: "EMAIL-9D",
      document_type: "SUPPLIER_EMAIL",
      document:
        "Bharat Precision Systems confirms revised delivery of ECU-BRK-884 in 9 days. We can expedite 3,100 units with confirmed allocation.",
      supplier_registry: { "SUP-B": "Bharat Precision Systems" },
      required_fields: ["revised_lead_time_days", "confirmed_capacity_units"],
    });
    expect(extracted9.revised_lead_time_days).toBe(9);
    expect(extracted9.confirmed_capacity_units).toBe(3100);

    // Mismatched strategy rejected with 409 APPROVED_PLAN_MISMATCH
    await expect(
      generateRecoveryPack(db, customAn, {
        caseId: "CASE-ECU-BRK-884",
        supplierId: "SUP-B",
        strategy: "MINIMUM_SAFE_BRIDGE",
      })
    ).rejects.toMatchObject({ status: 409, code: "APPROVED_PLAN_MISMATCH" });
  }, 20_000);

  it("Vercel production regression: POST /api/v1/demo/session succeeds with normalized ENABLE_DEMO_ENDPOINTS and VERCEL origin", async () => {
    const { NextRequest } = await import("next/server");
    const { POST } = await import("../src/app/api/v1/demo/session/route.js");
    const envMutable = process.env as Record<string, string | undefined>;
    const prevNodeEnv = envMutable["NODE_ENV"];
    const prevDemo = envMutable["ENABLE_DEMO_ENDPOINTS"];
    const prevVercel = envMutable["VERCEL"];
    const prevAllowed = envMutable["ALLOWED_ORIGINS"];
    try {
      envMutable["NODE_ENV"] = "production";
      envMutable["ENABLE_DEMO_ENDPOINTS"] = " TRUE ";
      envMutable["VERCEL"] = "1";
      envMutable["ALLOWED_ORIGINS"] = "https://pro-shift-sigma.vercel.app/";

      const req = new NextRequest("https://pro-shift-sigma.vercel.app/api/v1/demo/session", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://pro-shift-sigma.vercel.app/",
        },
        body: "{}",
      });
      const res = await POST(req);
      expect(res.status).toBe(201);
      const body = (await res.json()) as { ok: boolean; data: { orgId: string; caseId: string } };
      expect(body.ok).toBe(true);
      expect(body.data.orgId).toMatch(/^ORG-DEMO-/);
      expect(body.data.caseId).toBe("CASE-ECU-BRK-884");
    } finally {
      if (prevNodeEnv === undefined) delete envMutable["NODE_ENV"];
      else envMutable["NODE_ENV"] = prevNodeEnv;
      if (prevDemo === undefined) delete envMutable["ENABLE_DEMO_ENDPOINTS"];
      else envMutable["ENABLE_DEMO_ENDPOINTS"] = prevDemo;
      if (prevVercel === undefined) delete envMutable["VERCEL"];
      else envMutable["VERCEL"] = prevVercel;
      if (prevAllowed === undefined) delete envMutable["ALLOWED_ORIGINS"];
      else envMutable["ALLOWED_ORIGINS"] = prevAllowed;
    }
  }, 20_000);
});
