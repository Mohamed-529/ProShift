import { randomUUID } from "node:crypto";
import type { Db } from "mongodb";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { evaluateDecisionFragility } from "../src/domain/fragility.js";
import { getConfig } from "../src/backend/config.js";
import { closeAllMongoClients, getDb } from "../src/backend/db.js";
import type { AuthenticatedSession } from "../src/backend/auth.js";
import { seedSyntheticDemoWorkspace } from "../src/backend/services/case-service.js";
import { simulateCaseFragility } from "../src/backend/services/fragility-service.js";

describe("IMP-3 — Decision Fragility Simulator (Decimal.js Full Precision)", () => {
  const baseParams = {
    availableInventoryUnits: 5000,
    dailyConsumptionUnits: 1000,
    orderQuantityUnits: 5000,
    originalLeadTimeHours: 96,
    revisedSupplierLeadTimeHours: 168,
    elapsedHours: 2,
    approvalDurationHours: 2,
    safetyBufferHours: 4,
    emergencyArrivalHours: 100,
    confirmedEmergencyCapacityUnits: 5000,
    unitPriceInr: 650,
    expeditePremiumPerUnitInr: 100,
    fixedExpediteCostInr: 0,
    downtimeCostPerHourInr: 50_000,
    qualityCertValid: true,
    hasPendingContradiction: false,
  };

  it("computes exact canonical timeline cutoffs and T+2h unit cliff (2,334 safe +57.6s vs 2,333 BUFFER_VIOLATED)", () => {
    const safe = evaluateDecisionFragility(baseParams, {});
    expect(safe.classification).toBe("SAFE");
    expect(safe.timeline.runwayHours).toBe("120");
    expect(safe.timeline.originalFallbackCutoffHours).toBe("18");
    expect(safe.timeline.emergencyConfirmationCutoffHours).toBe("14");
    expect(safe.timeline.standardArrivalHours).toBe("172");
    expect(safe.requiredSplit.emergencyUnits).toBe(2334);
    expect(safe.requiredSplit.balanceUnits).toBe(2666);
    expect(safe.margins.bufferMarginMinutes).toBe("0.96");
    expect(safe.margins.bufferMarginSeconds).toBe("57.6");
    expect(safe.insights.unitCliffMessage).toBe("57.6 seconds of additional protection.");
    expect(safe.boundaries.nearestUnsafeAllocationUnits).toBe(2333);

    const cliff = evaluateDecisionFragility(baseParams, { overrideExpediteUnits: 2333 });
    expect(cliff.classification).toBe("BUFFER_VIOLATED");
    expect(cliff.margins.bufferMarginMinutes).toBe("-0.48");
    expect(cliff.margins.bufferMarginSeconds).toBe("-28.8");
  });

  it("verifies incremental protection (2,400 units = 96.00 min, +₹6,600 buys 95.04 min) and arrival cutoffs (116h vs 120h)", () => {
    const p2400 = evaluateDecisionFragility(baseParams, { overrideExpediteUnits: 2400 });
    expect(p2400.classification).toBe("SAFE");
    expect(p2400.margins.bufferMarginMinutes).toBe("96");
    expect(p2400.insights.incrementalProtectionMessage).toBe("₹6,600 more buys 95.04 extra minutes.");

    // Emergency arrival at 116h (when 2,334 units bridge) -> >116h violates buffer
    const at116 = evaluateDecisionFragility({ ...baseParams, emergencyArrivalHours: 116 }, {});
    expect(at116.classification).toBe("SAFE");

    const over116 = evaluateDecisionFragility({ ...baseParams, emergencyArrivalHours: 116.5 }, { overrideExpediteUnits: 2334 });
    expect(["BUFFER_VIOLATED", "PHYSICAL_STOCKOUT"]).toContain(over116.classification);
  });

  it("verifies exact break-even premium (₹1,113.96 advantageous vs ₹1,113.97 disadvantageous)", () => {
    const base = evaluateDecisionFragility(baseParams, {});
    expect(base.boundaries.breakEvenFreightPremiumPerUnit).toBe("1113.96");

    const adv = evaluateDecisionFragility(baseParams, {
      freightPremiumDelta: 1013.96, // 100 + 1013.96 = 1113.96
    });
    expect(adv.classification).toBe("SAFE");

    const disadv = evaluateDecisionFragility(baseParams, {
      freightPremiumDelta: 1013.97, // 100 + 1013.97 = 1113.97
    });
    expect(disadv.classification).toBe("ECONOMICALLY_DISADVANTAGEOUS");
  });

  it("handles combined perturbations, WOULD_INVALIDATE, CAPACITY_INFEASIBLE, INSUFFICIENT_EVIDENCE, and zero-burn edge cases", () => {
    const expired = evaluateDecisionFragility(baseParams, { simulateCertExpiry: true });
    expect(expired.classification).toBe("WOULD_INVALIDATE");

    const contra = evaluateDecisionFragility(baseParams, { simulateContradiction: true });
    expect(contra.classification).toBe("WOULD_INVALIDATE");

    const capFail = evaluateDecisionFragility(baseParams, { capacityDeltaPct: -60 }); // 5000 * 0.4 = 2000 < 2334
    expect(capFail.classification).toBe("CAPACITY_INFEASIBLE");

    const missingProof = evaluateDecisionFragility(
      { ...baseParams, confirmedEmergencyCapacityUnits: null },
      {}
    );
    expect(missingProof.classification).toBe("INSUFFICIENT_EVIDENCE");

    const combined = evaluateDecisionFragility(baseParams, {
      delayDeltaHours: 12,
      capacityDeltaPct: -20,
      freightPremiumDelta: 200,
      consumptionDeltaPct: 10,
      approvalDeltaHours: 2,
    });
    expect(combined.classification).toBe("SAFE");
    expect(combined.requiredSplit.emergencyUnits).toBeGreaterThan(2334);

    // Zero-burn edge case (safe + cert expiry)
    const zeroBurn = evaluateDecisionFragility({ ...baseParams, dailyConsumptionUnits: 0 }, {});
    expect(zeroBurn.classification).toBe("SAFE");
    expect(zeroBurn.requiredSplit.emergencyUnits).toBe(0);

    const zeroBurnExpired = evaluateDecisionFragility(
      { ...baseParams, dailyConsumptionUnits: 0 },
      { simulateCertExpiry: true, overrideExpediteUnits: 100 }
    );
    expect(zeroBurnExpired.classification).toBe("WOULD_INVALIDATE");

    // Physical stockout (emergency arrival > runway) & full expedite (balanceUnits = 0)
    const physStockout = evaluateDecisionFragility(
      { ...baseParams, emergencyArrivalHours: 130 },
      { overrideExpediteUnits: 5000 }
    );
    expect(physStockout.classification).toBe("PHYSICAL_STOCKOUT");

    const fullExpSafe = evaluateDecisionFragility(
      { ...baseParams, fixedExpediteCostInr: 5000 },
      { overrideExpediteUnits: 5000 }
    );
    expect(fullExpSafe.classification).toBe("SAFE");

    // Exact economic tie classification
    // 52h * 50,000 = 2,600,000 avoided loss; with 2,600 units at 1,000/u premium -> exact tie
    const tieRes = evaluateDecisionFragility(
      { ...baseParams, expeditePremiumPerUnitInr: 1000 },
      { overrideExpediteUnits: 2600 }
    );
    expect(tieRes.classification).toBe("SAFE");
    expect(tieRes.economics.isEconomicallyTie).toBe(true);

    // Zero emergency allocation (selectedEmergency = 0) & no-shortage scenario (minSafeUnits = 0)
    const zeroEmergency = evaluateDecisionFragility(baseParams, { overrideExpediteUnits: 0 });
    expect(zeroEmergency.classification).toBe("PHYSICAL_STOCKOUT");

    const noShortage = evaluateDecisionFragility(
      { ...baseParams, revisedSupplierLeadTimeHours: 72 },
      { freightPremiumDelta: -200 }
    );
    expect(noShortage.classification).toBe("SAFE");
    expect(noShortage.boundaries.nearestUnsafeAllocationUnits).toBeNull();
  });

  describe("MongoDB DB Immutability & Service Governance", () => {
    const cfg = getConfig();
    const hasMongo = Boolean(cfg.mongoUri);
    const orgId = `ORG-FRAG-${randomUUID().slice(0, 8)}`;
    const dbName = `${cfg.dbName}_frag_${randomUUID().slice(0, 6)}`;
    let db: Db;

    const analyst: AuthenticatedSession = {
      sessionId: "SESS-FRAG-AN",
      userId: "USR-FRAG-AN",
      orgId,
      email: "analyst@frag.local",
      name: "Frag Analyst",
      role: "ANALYST",
      expiresAt: new Date("2027-01-01T00:00:00.000Z"),
    };

    beforeAll(async () => {
      if (!hasMongo) return;
      db = await getDb(dbName);
      await seedSyntheticDemoWorkspace(db, { orgId, demoPassword: "TestPassword#Frag1!", resetExisting: true });
    }, 120_000);

    afterAll(async () => {
      if (!hasMongo) return;
      await (db as Db | undefined)?.dropDatabase();
      await closeAllMongoClients();
    }, 60_000);

    it.skipIf(!hasMongo)("runs read-only fragility simulation without mutating case version, evidence, or audit log", async () => {
      const beforeCase = await db.collection("recovery_cases").findOne({ orgId, caseId: "CASE-ECU-BRK-884" });
      const beforeAuditCount = await db.collection("audit_events").countDocuments({ orgId, caseId: "CASE-ECU-BRK-884" });

      const sim = await simulateCaseFragility(db, analyst, {
        caseId: "CASE-ECU-BRK-884",
        supplierId: "SUP-B",
        perturbations: {
          delayDeltaHours: 12,
          capacityDeltaPct: -20,
          freightPremiumDelta: 200,
          consumptionDeltaPct: 10,
          approvalDeltaHours: 2,
          simulateCertExpiry: true,
        },
      });
      expect(sim.classification).toBe("WOULD_INVALIDATE");

      const afterCase = await db.collection("recovery_cases").findOne({ orgId, caseId: "CASE-ECU-BRK-884" });
      const afterAuditCount = await db.collection("audit_events").countDocuments({ orgId, caseId: "CASE-ECU-BRK-884" });
      expect(afterCase?.["version"]).toBe(beforeCase?.["version"]);
      expect(afterCase?.["state"]).toBe(beforeCase?.["state"]);
      expect(afterAuditCount).toBe(beforeAuditCount);

      // Default supplier fallback (omitted supplierId) + custom elapsedHours
      const defaultSup = await simulateCaseFragility(db, analyst, {
        caseId: "CASE-ECU-BRK-884",
        elapsedHours: 4,
        perturbations: { delayDeltaHours: 72 },
      });
      expect(defaultSup.requiredSplit.minimumSafeBridgeUnits).toBeGreaterThan(0);

      // Supplier with null confirmedCapacityUnits (SUP-C) -> INSUFFICIENT_EVIDENCE
      const nullCap = await simulateCaseFragility(db, analyst, {
        caseId: "CASE-ECU-BRK-884",
        supplierId: "SUP-C",
        perturbations: {},
      });
      expect(nullCap.classification).toBe("INSUFFICIENT_EVIDENCE");

      // Case with no suppliers -> conservative fallback path (qualityCertValid: false -> WOULD_INVALIDATE)
      await db.collection("suppliers").deleteMany({ orgId, caseId: "CASE-ECU-BRK-884" });
      const noSupplier = await simulateCaseFragility(db, analyst, {
        caseId: "CASE-ECU-BRK-884",
        perturbations: {},
      });
      expect(noSupplier.classification).toBe("WOULD_INVALIDATE");
    }, 60_000);
  });
});
