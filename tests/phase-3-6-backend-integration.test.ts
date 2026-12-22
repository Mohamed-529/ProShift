import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "mongodb";
import { getConfig } from "../src/backend/config.js";
import { closeAllMongoClients, getDb } from "../src/backend/db.js";
import { MongoRepository } from "../src/backend/repositories.js";
import { type AuthenticatedSession } from "../src/backend/auth.js";
import {
  approveCaseDecision,
  executeCaseDecision,
  rejectCaseDecision,
} from "../src/backend/services/approval-service.js";
import {
  addOrUpdateSupplier,
  assertDemoEnabled,
  createCase,
  seedSyntheticDemoWorkspace,
} from "../src/backend/services/case-service.js";
import {
  analyzeCase,
  computeCaseAnalysis,
  generateCaseEvidenceRequest,
} from "../src/backend/services/decision-service.js";
import {
  ensureCaseIdPresent,
  ingestDocumentOrEmail,
  mapActorForAudit,
  verifyOrRejectEvidence,
} from "../src/backend/services/evidence-service.js";

const cfg = getConfig();
const hasMongo = Boolean(cfg.mongoUri);

describe.skipIf(!hasMongo)("Phase 3.6 — Real MongoDB Backend Correctness & Service Coverage", () => {
  const dbName = `proofshift_test_p36_${randomUUID().slice(0, 8)}`;
  const orgId = `ORG-P36-${randomUUID().slice(0, 6)}`;
  let db: Db;

  const analystSession: AuthenticatedSession = {
    sessionId: "SESS-AN",
    userId: "USR-AN-01",
    orgId,
    email: "analyst@p36.local",
    name: "P36 Analyst",
    role: "ANALYST",
    expiresAt: new Date("2027-01-01T00:00:00.000Z"),
  };
  const qualitySession: AuthenticatedSession = {
    ...analystSession,
    sessionId: "SESS-QL",
    userId: "USR-QL-01",
    email: "quality@p36.local",
    role: "QUALITY_LEAD",
  };
  const managerSession: AuthenticatedSession = {
    ...analystSession,
    sessionId: "SESS-MG",
    userId: "USR-MGR-01",
    email: "manager@p36.local",
    role: "PROCUREMENT_MANAGER",
  };
  const auditorSession: AuthenticatedSession = {
    ...analystSession,
    sessionId: "SESS-AU",
    userId: "USR-AUD-01",
    email: "auditor@p36.local",
    role: "AUDITOR",
  };

  beforeAll(async () => {
    db = await getDb(dbName);
    await seedSyntheticDemoWorkspace(db, {
      orgId,
      demoPassword: "TestPassword!2026",
      resetExisting: true,
    });
  }, 120000);

  afterAll(async () => {
    if (hasMongo) {
      await db.dropDatabase();
    }
    await closeAllMongoClients();
  });

  it("4. READ-ONLY API PURITY: computeCaseAnalysis never mutates state, version, snapshots, or audit log", async () => {
    const repo = new MongoRepository(db);
    const created = await createCase(db, analystSession, {
      title: "Read-Only Purity Case",
      inventory: {
        componentId: "ECU-PURE-100",
        availableInventoryUnits: 2000,
        dailyConsumptionUnits: 1000,
        operatingHoursPerDay: 24,
        requiredQuantityUnits: 2000,
        approvalDurationHours: 2,
        safetyBufferHours: 4,
        incidentTimestampIso: new Date().toISOString(),
        downtimeCostPerHour: 25000,
        revenueExposurePerUnit: 10000,
        currency: "INR",
        isSyntheticAssumption: true,
      },
    });
    await addOrUpdateSupplier(db, analystSession, created.caseId, {
      id: "SUP-PURE-1",
      name: "Pure Logistics Ltd",
      currency: "INR",
      unitPrice: 400,
      deliveryHours: 24,
      confirmedCapacityUnits: 2000,
      qualityCertStatus: "VERIFIED",
      priceStatus: "CONFIRMED",
      evidenceStatus: "VERIFIED",
      missingEvidenceFields: [],
      evidenceIds: [],
    });

    const beforeAuditCount = (await repo.listAuditEvents(orgId, created.caseId)).length;
    // Repeated AUDITOR / read-only analysis calls
    for (let i = 0; i < 3; i += 1) {
      const pure = await computeCaseAnalysis(db, auditorSession, created.caseId);
      expect(pure.analysisResult.caseState).toBe("DRAFT");
      expect(pure.analysisResult.caseVersion).toBe(1);
    }
    const afterCase = await repo.getCase(orgId, created.caseId);
    const afterAuditCount = (await repo.listAuditEvents(orgId, created.caseId)).length;
    expect(afterCase.state).toBe("DRAFT");
    expect(afterCase.version).toBe(1);
    expect(afterAuditCount).toBe(beforeAuditCount);

    // Explicit POST /analyze advances DRAFT -> AWAITING_APPROVAL
    const analyzed = await analyzeCase(db, analystSession, created.caseId);
    expect(analyzed.caseState).toBe("AWAITING_APPROVAL");
    expect(analyzed.caseVersion).toBe(2);
  });

  it("1 & 3. PENDING CONTRADICTION EXECUTION BLOCK + ATOMIC STALE EVIDENCE HANDLING", async () => {
    const repo = new MongoRepository(db);
    const caseId = "CASE-ECU-BRK-884";

    // Analyze Chennai demo case -> AWAITING_APPROVAL
    const a1 = await analyzeCase(db, analystSession, caseId, {
      currentTimestampIso: "2026-12-21T00:00:00.000Z",
      elapsedHours: 0,
    });
    expect(a1.caseState).toBe("AWAITING_APPROVAL");

    // Approve SUP-B (96h)
    const approved = await approveCaseDecision(db, managerSession, {
      caseId,
      supplierId: "SUP-B",
      expectedVersion: a1.caseVersion,
      reason: "Approve verified SUP-B 96h",
      elapsedHours: 0,
      timestampIso: "2026-12-21T02:00:00.000Z",
      idempotencyKey: "p36-approve-1",
    });
    expect(approved.state).toBe("APPROVED");

    // Idempotent replay of approve
    const approvedReplay = await approveCaseDecision(db, managerSession, {
      caseId,
      supplierId: "SUP-B",
      expectedVersion: a1.caseVersion,
      reason: "Approve verified SUP-B 96h",
      elapsedHours: 0,
      timestampIso: "2026-12-21T02:00:00.000Z",
      idempotencyKey: "p36-approve-1",
    });
    expect(approvedReplay.version).toBe(approved.version);

    // Ingest newer conflicting 168h email for SUP-B (creates CONFLICT/UNVERIFIED V2)
    const email168 = [
      "From: ops@bharatprecision.example",
      "Subject: Urgent revision ECU-BRK-884",
      "Bharat Precision Systems confirms allocation of 5,000 units.",
      "Due to Ennore Port congestion, our previously committed delivery lead time of 4 days for ECU-BRK-884 has been revised to 7 days.",
      "The agreed unit price remains ₹650 per unit.",
    ].join("\n");

    const ing = await ingestDocumentOrEmail(db, analystSession, {
      caseId,
      filename: "late-168h.eml",
      buffer: Buffer.from(email168, "utf8"),
      declaredType: "SUPPLIER_EMAIL",
      useLiveGemini: false,
      timestampIso: "2026-12-21T03:00:00.000Z",
    });
    const pendingDeliveryEv = ing.createdEvidence.find((e) => e.field === "deliveryHours");
    expect(pendingDeliveryEv).toBeDefined();

    // Execution MUST be blocked by REVIEW_HOLD_CONTRADICTION while 168h contradiction is pending
    await expect(
      executeCaseDecision(db, managerSession, {
        caseId,
        expectedVersion: Number(approved.version),
        reason: "Attempt execute despite pending 168h contradiction",
        timestampIso: "2026-12-21T03:05:00.000Z",
      })
    ).rejects.toThrow(/REVIEW_HOLD/);

    // Attempt to verify a STALE (v1, older timestamp) delivery evidence must NOT corrupt SUP-B's 96h
    const staleEvId = "EV-STALE-TEST-V1";
    await repo.saveEvidence({
      orgId,
      id: staleEvId,
      caseId,
      supplierId: "SUP-B",
      componentId: "ECU-BRK-884",
      field: "deliveryHours",
      value: 240,
      unit: "hours",
      status: "UNVERIFIED",
      sourceDocumentId: "DOC-STALE",
      sourceExcerpt: "10 days",
      observedAtIso: "2026-12-20T00:00:00.000Z",
      version: 1,
      contentHash: "stale-h",
      isSyntheticAssumption: false,
    });
    const staleRes = await verifyOrRejectEvidence(db, qualitySession, {
      caseId,
      evidenceId: staleEvId,
      decision: "VERIFY",
      reason: "Try verifying stale record",
      timestampIso: "2026-12-21T03:10:00.000Z",
    });
    expect(staleRes.revalidationStatus).toBe("STALE_IGNORED");
    const supBAfterStale = await repo.getSupplier(orgId, caseId, "SUP-B");
    expect(supBAfterStale.deliveryHours).toBe(96);

    // Wrong-component evidence must NOT touch SUP-B either
    const wrongCompEvId = "EV-WRONG-COMP-V9";
    await repo.saveEvidence({
      orgId,
      id: wrongCompEvId,
      caseId,
      supplierId: "SUP-B",
      componentId: "ECU-OTHER-999",
      field: "deliveryHours",
      value: 300,
      unit: "hours",
      status: "UNVERIFIED",
      sourceDocumentId: "DOC-OTHER",
      sourceExcerpt: "300h",
      observedAtIso: "2026-12-21T03:15:00.000Z",
      version: 9,
      contentHash: "other-h",
      isSyntheticAssumption: false,
    });
    const wrongCompRes = await verifyOrRejectEvidence(db, qualitySession, {
      caseId,
      evidenceId: wrongCompEvId,
      decision: "VERIFY",
      reason: "Wrong component",
      timestampIso: "2026-12-21T03:16:00.000Z",
    });
    expect(wrongCompRes.revalidationStatus).toBe("UNRELATED_NO_CHANGE");
    const supBAfterWrongComp = await repo.getSupplier(orgId, caseId, "SUP-B");
    expect(supBAfterWrongComp.deliveryHours).toBe(96);

    // Now verify the real 168h delivery evidence -> invalidates APPROVED -> INVALIDATED_REOPENED
    const verified168 = await verifyOrRejectEvidence(db, qualitySession, {
      caseId,
      evidenceId: pendingDeliveryEv?.id ?? "",
      decision: "VERIFY",
      reason: "Confirmed 168h port delay",
      elapsedHours: 3,
      timestampIso: "2026-12-21T03:20:00.000Z",
    });
    expect(verified168.caseState).toBe("INVALIDATED_REOPENED");
    const supBAfter168 = await repo.getSupplier(orgId, caseId, "SUP-B");
    expect(supBAfter168.deliveryHours).toBe(168);

    // Verify remaining unverified evidence from the same revised email so no REVIEW_HOLD remains
    for (const extraEv of ing.createdEvidence) {
      if (extraEv.id === pendingDeliveryEv?.id) continue;
      await verifyOrRejectEvidence(db, qualitySession, {
        caseId,
        evidenceId: extraEv.id,
        decision: "VERIFY",
        reason: `Verified ${extraEv.field} from revised email`,
        elapsedHours: 3.1,
        timestampIso: "2026-12-21T03:25:00.000Z",
      });
    }

    // Complete reapproval workflow: reanalyze -> fresh approval (must select ONLY 168h v2, NOT 96h v1) -> execute
    const reanalyzed = await analyzeCase(db, analystSession, caseId, {
      currentTimestampIso: "2026-12-21T04:00:00.000Z",
      elapsedHours: 4,
    });
    expect(reanalyzed.caseState).toBe("AWAITING_APPROVAL");
    const freshApproved = await approveCaseDecision(db, managerSession, {
      caseId,
      supplierId: "SUP-B",
      expectedVersion: reanalyzed.caseVersion,
      reason: "Fresh approval with revised 168h",
      elapsedHours: 4,
      timestampIso: "2026-12-21T04:10:00.000Z",
    });
    expect(freshApproved.state).toBe("APPROVED");
    const executed = await executeCaseDecision(db, managerSession, {
      caseId,
      expectedVersion: Number(freshApproved.version),
      reason: "Execute fresh approval",
      timestampIso: "2026-12-21T04:15:00.000Z",
    });
    expect(executed.state).toBe("EXECUTED");
  }, 60_000);

  it("3b. PRODUCTION ELAPSED TIME: tests 0h, 2h, 8h, 18h, and expired (>18h) deadlines", async () => {
    const baseIso = "2026-12-21T00:00:00.000Z";
    const c = await createCase(db, analystSession, {
      title: "Deadline Progression Case",
      inventory: {
        componentId: "ECU-CLK-18",
        availableInventoryUnits: 5000,
        dailyConsumptionUnits: 1000,
        operatingHoursPerDay: 24,
        requiredQuantityUnits: 5000,
        approvalDurationHours: 2,
        safetyBufferHours: 4,
        incidentTimestampIso: baseIso,
        downtimeCostPerHour: 50000,
        revenueExposurePerUnit: 15000,
        currency: "INR",
        isSyntheticAssumption: true,
      },
    });
    await addOrUpdateSupplier(db, analystSession, c.caseId, {
      id: "SUP-CLK-B",
      name: "Clock Verified Co",
      currency: "INR",
      unitPrice: 650,
      deliveryHours: 96,
      confirmedCapacityUnits: 5000,
      qualityCertStatus: "VERIFIED",
      priceStatus: "CONFIRMED",
      evidenceStatus: "VERIFIED",
      missingEvidenceFields: [],
      evidenceIds: [],
    });

    for (const [hr, expectedStatus] of [
      [0, "SAFE_WINDOW_OPEN"],
      [2, "SAFE_WINDOW_OPEN"],
      [8, "SAFE_WINDOW_OPEN"],
      [18, "SAFE_WINDOW_OPEN"],
      [20, "DEADLINE_EXPIRED"],
    ] as const) {
      const ts = new Date(Date.parse(baseIso) + hr * 3600 * 1000).toISOString();
      const res = await computeCaseAnalysis(db, analystSession, c.caseId, {
        currentTimestampIso: ts,
      });
      expect(res.analysisResult.deadline.status).toBe(expectedStatus);
      expect(Number(res.analysisResult.deadline.remainingDecisionHours)).toBeCloseTo(18 - hr, 4);
    }

    // Also verify production clock derivation when NODE_ENV=production and isSyntheticAssumption=false
    const twoHoursAgo = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
    const prodCase = await createCase(db, analystSession, {
      title: "Production Clock Case",
      inventory: {
        componentId: "ECU-CLK-700",
        availableInventoryUnits: 5000,
        dailyConsumptionUnits: 1000,
        operatingHoursPerDay: 24,
        requiredQuantityUnits: 5000,
        approvalDurationHours: 2,
        safetyBufferHours: 4,
        incidentTimestampIso: twoHoursAgo,
        downtimeCostPerHour: 50000,
        revenueExposurePerUnit: 15000,
        currency: "INR",
        isSyntheticAssumption: false,
      },
    });
    await addOrUpdateSupplier(db, analystSession, prodCase.caseId, {
      id: "SUP-PROD-B",
      name: "Prod Verified Co",
      currency: "INR",
      unitPrice: 650,
      deliveryHours: 96,
      confirmedCapacityUnits: 5000,
      qualityCertStatus: "VERIFIED",
      priceStatus: "CONFIRMED",
      evidenceStatus: "VERIFIED",
      missingEvidenceFields: [],
      evidenceIds: [],
    });
    const prodIng = await ingestDocumentOrEmail(db, analystSession, {
      caseId: prodCase.caseId,
      filename: "prod-quote.eml",
      buffer: Buffer.from("Prod Verified Co ECU-CLK-700: Firm unit price ₹650 per unit. We confirm allocation of 5,000 units.", "utf8"),
      declaredType: "SUPPLIER_EMAIL",
      useLiveGemini: false,
    });
    vi.stubEnv("NODE_ENV", "production");
    try {
      const prodAnalysis = await computeCaseAnalysis(db, analystSession, prodCase.caseId, {
        currentTimestampIso: "2020-01-01T00:00:00.000Z", // ignored in production!
        elapsedHours: 99, // ignored in production!
      });
      const rem = Number(prodAnalysis.analysisResult.deadline.remainingDecisionHours);
      expect(rem).toBeGreaterThan(15.5);
      expect(rem).toBeLessThan(16.5);

      for (const ev of prodIng.createdEvidence) {
        await verifyOrRejectEvidence(db, qualitySession, {
          caseId: prodCase.caseId,
          evidenceId: ev.id,
          decision: "VERIFY",
          reason: "Verified in production clock mode",
          elapsedHours: 99, // ignored in production!
        });
      }

      // Exercise computeCaseAnalysis with an ACTIVE approval snapshot
      const analyzedProd = await analyzeCase(db, analystSession, prodCase.caseId);
      await approveCaseDecision(db, managerSession, {
        caseId: prodCase.caseId,
        supplierId: "SUP-PROD-B",
        expectedVersion: analyzedProd.caseVersion,
        reason: "Production clock approval",
      });
      const withActiveSnap = await computeCaseAnalysis(db, auditorSession, prodCase.caseId);
      expect(withActiveSnap.analysisResult.caseState).toBe("APPROVED");

      // Exercise PROVIDER_UNAVAILABLE fallback branch in evidence-service.ts
      vi.stubEnv("GEMINI_API_KEY", "invalid-test-key");
      const fallbackIng = await ingestDocumentOrEmail(db, analystSession, {
        caseId: prodCase.caseId,
        filename: "prod-fallback.eml",
        buffer: Buffer.from("Prod Verified Co ECU-CLK-700: We confirm allocation of 5,000 units.", "utf8"),
        declaredType: "SUPPLIER_EMAIL",
        useLiveGemini: true,
      });
      expect(fallbackIng.extractionMode).toBe("PROVIDER_UNAVAILABLE");
    } finally {
      vi.unstubAllEnvs();
    }
  }, 60_000);

  it("5 & 6. REAL DECISION CLOCK + CONFIGURABLE BUSINESS ASSUMPTIONS (quantities, suppliers, probabilities)", async () => {
    // Live case with incident 5 hours ago -> real server clock reduces remaining window
    const fiveHoursAgo = new Date(Date.now() - 5 * 3600 * 1000).toISOString();
    const liveCase = await createCase(db, analystSession, {
      title: "Configurable Multi-Supplier Live Case",
      inventory: {
        componentId: "ECU-CFG-2000",
        availableInventoryUnits: 4000,
        dailyConsumptionUnits: 1200, // 50/hr => 80h coverage
        operatingHoursPerDay: 24,
        requiredQuantityUnits: 2000,
        approvalDurationHours: 2,
        safetyBufferHours: 4,
        incidentTimestampIso: fiveHoursAgo,
        downtimeCostPerHour: 30000,
        revenueExposurePerUnit: 12000,
        currency: "INR",
        isSyntheticAssumption: false,
      },
      policyAssumptions: {
        capacityResponseHours: 2,
        capacityAcquisitionCost: 5000,
        capacityConfirmProbability: "0.8",
        qualityCertResponseHours: 3,
        qualityCertAcquisitionCost: 8000,
        qualityCertConfirmProbability: "0.6",
      },
    });

    await addOrUpdateSupplier(db, analystSession, liveCase.caseId, {
      id: "SUP-CFG-1",
      name: "Fallback Verified Co",
      currency: "INR",
      unitPrice: 700,
      deliveryHours: 48,
      confirmedCapacityUnits: 2000,
      qualityCertStatus: "VERIFIED",
      priceStatus: "CONFIRMED",
      evidenceStatus: "VERIFIED",
      missingEvidenceFields: [],
      evidenceIds: [],
    });
    await addOrUpdateSupplier(db, analystSession, liveCase.caseId, {
      id: "SUP-CFG-2",
      name: "Fast Unconfirmed Co",
      currency: "INR",
      unitPrice: 400,
      deliveryHours: 24,
      confirmedCapacityUnits: null,
      qualityCertStatus: "VERIFIED",
      priceStatus: "CONFIRMED",
      evidenceStatus: "UNVERIFIED",
      missingEvidenceFields: ["capacityUnits"],
      evidenceIds: [],
    });

    const analysis = await computeCaseAnalysis(db, analystSession, liveCase.caseId);
    // Total window = 80 - 48 - 2 - 4 = 26h; with ~5h elapsed on real server clock, remaining ~21h
    const rem = Number(analysis.analysisResult.deadline.remainingDecisionHours);
    expect(rem).toBeGreaterThan(20.5);
    expect(rem).toBeLessThan(21.5);

    // VoI uses configured assumptions (responseHours=2, acquisitionCost=5000) & requiredQuantityUnits=2000
    const capReq = analysis.analysisResult.voi.rankedRequests.find(
      (r) => r.supplierId === "SUP-CFG-2"
    );
    expect(capReq).toBeDefined();
    expect(capReq?.responseHours).toBe("2");
    expect(capReq?.acquisitionCost).toBe("5000.00");
    // Expected post-evidence loss with 0.8 * (2000 * 400) + 0.2 * (2000 * 700) = 640k + 280k = 920k
    expect(capReq?.postEvidenceExpectedLoss).toBe("920000.00");

    // Verify Tamil evidence request & rejectCaseDecision coverage
    const taDraft = await generateCaseEvidenceRequest(db, analystSession, liveCase.caseId, "TA");
    expect(taDraft?.language).toBe("TA");

    const analyzed = await analyzeCase(db, analystSession, liveCase.caseId);
    const rejected = await rejectCaseDecision(db, managerSession, {
      caseId: liveCase.caseId,
      expectedVersion: analyzed.caseVersion,
      reason: "Reject for budget review",
    });
    expect(rejected.state).toBe("REJECTED");
    expect(() => ensureCaseIdPresent("")).toThrow();
    expect(ensureCaseIdPresent(liveCase.caseId)).toBe(liveCase.caseId);
  });

  it("7. BACKEND SERVICE COVERAGE: execution, rejection, idempotency, expired/non-delivery evidence, and unparsed files", async () => {
    const repo = new MongoRepository(db);
    const execCase = await createCase(db, analystSession, {
      title: "Execution & Evidence Branches Case",
      inventory: {
        componentId: "ECU-EXEC-500",
        availableInventoryUnits: 5000,
        dailyConsumptionUnits: 1000,
        operatingHoursPerDay: 24,
        requiredQuantityUnits: 5000,
        approvalDurationHours: 2,
        safetyBufferHours: 4,
        incidentTimestampIso: "2026-12-21T00:00:00.000Z",
        downtimeCostPerHour: 50000,
        revenueExposurePerUnit: 15000,
        currency: "INR",
        isSyntheticAssumption: true,
      },
    });
    await addOrUpdateSupplier(db, analystSession, execCase.caseId, {
      id: "SUP-EX-1",
      name: "Exec Verified Supplier",
      currency: "INR",
      unitPrice: 550,
      deliveryHours: 48,
      confirmedCapacityUnits: 5000,
      qualityCertStatus: "VERIFIED",
      priceStatus: "CONFIRMED",
      evidenceStatus: "VERIFIED",
      missingEvidenceFields: [],
      evidenceIds: [],
    });

    // No missing fields -> generateCaseEvidenceRequest returns null
    const noReq = await generateCaseEvidenceRequest(db, analystSession, execCase.caseId, "EN");
    expect(noReq).toBeNull();

    // Ingest unparsed binary PDF -> HUMAN_REVIEW_REQUIRED
    const unparsed = await ingestDocumentOrEmail(db, analystSession, {
      caseId: execCase.caseId,
      filename: "scan.pdf",
      buffer: Buffer.from([0x25, 0x50, 0x44, 0x46, 0x00, 0xff]),
      declaredType: "OCR_SCAN",
    });
    expect(unparsed.extractionMode).toBe("HUMAN_REVIEW_REQUIRED");

    // Ingest price & capacity email for SUP-EX-1
    const emailTxt = [
      "Exec Verified Supplier for ECU-EXEC-500:",
      "Firm unit price ₹540 per unit. We confirm allocation of 5,000 units.",
    ].join("\n");
    const ing = await ingestDocumentOrEmail(db, analystSession, {
      caseId: execCase.caseId,
      filename: "exec-quote.eml",
      buffer: Buffer.from(emailTxt, "utf8"),
      declaredType: "SUPPLIER_EMAIL",
      useLiveGemini: false,
      timestampIso: "2026-12-21T01:00:00.000Z",
    });
    const priceEv = ing.createdEvidence.find((e) => e.field === "unitPrice");
    const capEv = ing.createdEvidence.find((e) => e.field === "capacityUnits");
    expect(priceEv).toBeDefined();
    expect(capEv).toBeDefined();

    // Verify price & capacity with idempotency
    const vPrice = await verifyOrRejectEvidence(db, qualitySession, {
      caseId: execCase.caseId,
      evidenceId: priceEv?.id ?? "",
      decision: "VERIFY",
      reason: "Price confirmed",
      idempotencyKey: "exec-verify-price",
      timestampIso: "2026-12-21T01:10:00.000Z",
    });
    const vPriceReplay = await verifyOrRejectEvidence(db, qualitySession, {
      caseId: execCase.caseId,
      evidenceId: priceEv?.id ?? "",
      decision: "VERIFY",
      reason: "Price confirmed",
      idempotencyKey: "exec-verify-price",
      timestampIso: "2026-12-21T01:10:00.000Z",
    });
    expect(vPriceReplay.evidence.id).toBe(vPrice.evidence.id);

    await verifyOrRejectEvidence(db, qualitySession, {
      caseId: execCase.caseId,
      evidenceId: capEv?.id ?? "",
      decision: "VERIFY",
      reason: "Capacity confirmed",
      timestampIso: "2026-12-21T01:15:00.000Z",
    });

    // Reject an unverified qualityCert evidence record (should not block execution once rejected)
    await repo.saveEvidence({
      orgId,
      id: "EV-REJECT-QC",
      caseId: execCase.caseId,
      supplierId: "SUP-EX-1",
      componentId: "ECU-EXEC-500",
      field: "qualityCert",
      value: true,
      unit: null,
      status: "UNVERIFIED",
      sourceDocumentId: "DOC-QC",
      sourceExcerpt: "cert",
      observedAtIso: "2026-12-21T01:20:00.000Z",
      version: 1,
      contentHash: "qc-h",
      isSyntheticAssumption: false,
    });
    const rejQc = await verifyOrRejectEvidence(db, qualitySession, {
      caseId: execCase.caseId,
      evidenceId: "EV-REJECT-QC",
      decision: "REJECT",
      reason: "Duplicate cert upload rejected",
      timestampIso: "2026-12-21T01:25:00.000Z",
    });
    expect(rejQc.evidence.status).toBe("CONFLICT");

    // Expired evidence throws 409 EXPIRED_EVIDENCE
    await repo.saveEvidence({
      orgId,
      id: "EV-EXP-QC",
      caseId: execCase.caseId,
      supplierId: "SUP-EX-1",
      componentId: "ECU-EXEC-500",
      field: "qualityCert",
      value: true,
      unit: null,
      status: "UNVERIFIED",
      sourceDocumentId: "DOC-EXP",
      sourceExcerpt: "expired cert",
      observedAtIso: "2026-12-21T01:26:00.000Z",
      expiresAtIso: "2026-12-20T00:00:00.000Z",
      version: 2,
      contentHash: "exp-h",
      isSyntheticAssumption: false,
    });
    await expect(
      verifyOrRejectEvidence(db, qualitySession, {
        caseId: execCase.caseId,
        evidenceId: "EV-EXP-QC",
        decision: "VERIFY",
        reason: "Should fail expired",
        timestampIso: "2026-12-21T01:27:00.000Z",
      })
    ).rejects.toThrow(/expired/i);

    // Reject expired one so it doesn't block execution
    await verifyOrRejectEvidence(db, qualitySession, {
      caseId: execCase.caseId,
      evidenceId: "EV-EXP-QC",
      decision: "REJECT",
      reason: "Reject expired cert",
      timestampIso: "2026-12-21T01:28:00.000Z",
    });

    const analyzed = await analyzeCase(db, analystSession, execCase.caseId, {
      currentTimestampIso: "2026-12-21T01:30:00.000Z",
      elapsedHours: 1.5,
    });
    const approved = await approveCaseDecision(db, managerSession, {
      caseId: execCase.caseId,
      supplierId: "SUP-EX-1",
      expectedVersion: analyzed.caseVersion,
      reason: "Approve SUP-EX-1",
      elapsedHours: 1.5,
      timestampIso: "2026-12-21T02:00:00.000Z",
    });
    const executed = await executeCaseDecision(db, managerSession, {
      caseId: execCase.caseId,
      expectedVersion: Number(approved.version),
      reason: "Execute simulated PO",
      timestampIso: "2026-12-21T02:05:00.000Z",
      idempotencyKey: "exec-idemp-1",
    });
    expect(executed.state).toBe("EXECUTED");
    const execReplay = await executeCaseDecision(db, managerSession, {
      caseId: execCase.caseId,
      expectedVersion: Number(approved.version),
      reason: "Execute simulated PO",
      timestampIso: "2026-12-21T02:05:00.000Z",
      idempotencyKey: "exec-idemp-1",
    });
    expect(execReplay.state).toBe("EXECUTED");

    // Helper & edge-branch coverage: assertDemoEnabled, mapActorForAudit, no-fallback case
    assertDemoEnabled(true);
    expect(() => {
      assertDemoEnabled(false);
    }).toThrow(/disabled/i);
    expect(mapActorForAudit({ id: "A1", name: "N", role: "QUALITY_LEAD", authenticated: true }).id).toBe("A1");

    // Idempotent seed without resetExisting
    const reseed = await seedSyntheticDemoWorkspace(db, { orgId, demoPassword: "TestPassword!2026" });
    expect(reseed.caseId).toBe("CASE-ECU-BRK-884");

    // Case with no eligible suppliers -> NO_FEASIBLE_FALLBACK & null baselineLoss
    const noSupCase = await createCase(db, analystSession, {
      title: "No Fallback Case",
      inventory: {
        componentId: "ECU-NO-SUP",
        availableInventoryUnits: 1000,
        dailyConsumptionUnits: 1000,
        operatingHoursPerDay: 24,
        requiredQuantityUnits: 1000,
        approvalDurationHours: 2,
        safetyBufferHours: 4,
        incidentTimestampIso: "2026-12-21T00:00:00.000Z",
        downtimeCostPerHour: 10000,
        revenueExposurePerUnit: 5000,
        currency: "INR",
        isSyntheticAssumption: true,
      },
    });
    const noSupAnalysis = await analyzeCase(db, analystSession, noSupCase.caseId);
    expect(noSupAnalysis.deadline.status).toBe("NO_FEASIBLE_FALLBACK");
    expect(noSupAnalysis.voi.baselineLoss).toBeNull();
  }, 60_000);
});
