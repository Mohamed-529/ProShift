import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "mongodb";
import { evaluateRescuePlan } from "../src/domain/rescue-planner.js";
import {
  buildRecoveryPackDocument,
  canonicalJson,
  computeRecoveryPackDigest,
  formatIndianCurrencyText,
  renderRecoveryPackPdf,
} from "../src/domain/recovery-pack.js";
import { Decimal } from "../src/domain/money.js";
import { DomainError } from "../src/domain/types.js";
import { getConfig } from "../src/backend/config.js";
import { closeAllMongoClients, getDb } from "../src/backend/db.js";
import { type AuthenticatedSession } from "../src/backend/auth.js";
import { seedSyntheticDemoWorkspace } from "../src/backend/services/case-service.js";
import { analyzeCase } from "../src/backend/services/decision-service.js";
import { approveCaseDecision } from "../src/backend/services/approval-service.js";
import { computeRescuePlanForCase } from "../src/backend/services/rescue-service.js";
import {
  exportRecoveryPackPdf,
  generateRecoveryPack,
  getStoredRecoveryPack,
  verifyRecoveryPackReceipt,
} from "../src/backend/services/recovery-pack-service.js";

describe("Phase 4.6 — Pillar 4 Rescue Planner & Pillar 5 Recovery Pack", () => {
  it("computes Preset A (Chennai Brake ECU) exact Decimal.js values, flexibility, and break-even premium", () => {
    const plan = evaluateRescuePlan({
      currency: "INR",
      availableInventoryUnits: 5000,
      dailyConsumptionUnits: 1000,
      orderQuantityUnits: 5000,
      baseUnitPrice: 650,
      expeditePremiumPerUnit: 100,
      fixedExpediteCost: 0,
      downtimeCostPerHour: 50000,
      revisedArrivalHours: 172,
      expeditedArrivalHours: 100,
      safetyBufferHours: 4,
      availableEmergencyCapacityUnits: 5000,
      customExpediteUnits: 2400,
    });

    expect(plan.coverageHours.toString()).toBe("120");
    expect(plan.shortageHours.toString()).toBe("52");
    expect(plan.rawBridgeUnits).toBe(2167);
    expect(plan.minimumSafeBridgeUnits).toBe(2334);

    const safeBridge = plan.strategies.find((s) => s.strategy === "MINIMUM_SAFE_BRIDGE");
    if (!safeBridge) throw new Error("Missing safeBridge");
    expect(safeBridge.expeditedUnits).toBe(2334);
    expect(safeBridge.balanceUnits).toBe(2666);
    expect(safeBridge.timingFlexibilityMinutes).toBe(0);
    expect(safeBridge.totalProcurementCost.toFixed(2)).toBe("3483400.00");
    expect(safeBridge.freightPremiumCost.toFixed(2)).toBe("233400.00");
    expect(safeBridge.projectedSavingsVsDelay.toFixed(2)).toBe("2366600.00");
    expect(safeBridge.breakEvenFreightPremiumPerUnit?.toFixed(2)).toBe("1113.97");
    expect(safeBridge.maxTwoDecimalNonLossPremium?.toFixed(2)).toBe("1113.96");

    const custom2400 = plan.strategies.find((s) => s.strategy === "CUSTOM_QUANTITY");
    expect(custom2400?.timingFlexibilityMinutes).toBe(96);

    const expAll = plan.strategies.find((s) => s.strategy === "EXPEDITE_ALL");
    expect(expAll?.timingFlexibilityMinutes).toBeNull();
    expect(expAll?.totalProcurementCost.toFixed(2)).toBe("3750000.00");

    const acceptDelay = plan.strategies.find((s) => s.strategy === "ACCEPT_DELAY");
    expect(acceptDelay?.totalOperationalCost.toFixed(2)).toBe("5850000.00");
  });

  it("computes Preset B (EV Battery Capacity Crunch), Preset C (Zero-Buffer), and 9-day delay with 3,100 units", () => {
    const presetB = evaluateRescuePlan({
      currency: "INR",
      availableInventoryUnits: 2400,
      dailyConsumptionUnits: 1200,
      orderQuantityUnits: 4000,
      baseUnitPrice: 920,
      expeditePremiumPerUnit: 100,
      fixedExpediteCost: 0,
      downtimeCostPerHour: 75000,
      revisedArrivalHours: 96,
      expeditedArrivalHours: 36,
      safetyBufferHours: 4,
      availableEmergencyCapacityUnits: 1800,
      customExpediteUnits: 1800,
    });
    expect(presetB.coverageHours.toString()).toBe("48");
    expect(presetB.minimumSafeBridgeUnits).toBe(2600);
    expect(presetB.shortfallUnits).toBe(800);
    expect(presetB.status).toBe("INFEASIBLE_UNDER_SAFETY_BUFFER");
    const custom1800 = presetB.strategies.find((s) => s.strategy === "CUSTOM_QUANTITY");
    expect(custom1800?.residualDowntimeHours.toString()).toBe("12");

    const presetC = evaluateRescuePlan({
      currency: "INR",
      availableInventoryUnits: 600,
      dailyConsumptionUnits: 1200,
      orderQuantityUnits: 3000,
      baseUnitPrice: 650,
      expeditePremiumPerUnit: 100,
      fixedExpediteCost: 0,
      downtimeCostPerHour: 60000,
      revisedArrivalHours: 24,
      expeditedArrivalHours: 24,
      safetyBufferHours: 4,
    });
    expect(presetC.coverageHours.toString()).toBe("12");
    expect(presetC.status).toBe("INFEASIBLE");

    const nineDay = evaluateRescuePlan({
      currency: "INR",
      availableInventoryUnits: 5000,
      dailyConsumptionUnits: 1000,
      orderQuantityUnits: 5000,
      baseUnitPrice: 650,
      expeditePremiumPerUnit: 100,
      fixedExpediteCost: 0,
      downtimeCostPerHour: 50000,
      revisedArrivalHours: 220,
      expeditedArrivalHours: 100,
      safetyBufferHours: 4,
      availableEmergencyCapacityUnits: 3100,
      customExpediteUnits: 3100,
    });
    expect(nineDay.minimumSafeBridgeUnits).toBe(4334);
    expect(nineDay.shortfallUnits).toBe(1234);
    const custom3100 = nineDay.strategies.find((s) => s.strategy === "CUSTOM_QUANTITY");
    expect(custom3100?.residualDowntimeHours.toString()).toBe("25.6");
  });

  it("rejects out-of-range expedite quantities (<0 or >orderQuantity) with DomainError (HTTP 422)", () => {
    expect(() =>
      evaluateRescuePlan({
        currency: "INR",
        availableInventoryUnits: 5000,
        dailyConsumptionUnits: 1000,
        orderQuantityUnits: 5000,
        baseUnitPrice: 650,
        expeditePremiumPerUnit: 100,
        fixedExpediteCost: 0,
        downtimeCostPerHour: 50000,
        revisedArrivalHours: 172,
        expeditedArrivalHours: 100,
        safetyBufferHours: 4,
        customExpediteUnits: 5001,
      })
    ).toThrow(DomainError);

    expect(() =>
      evaluateRescuePlan({
        currency: "INR",
        availableInventoryUnits: 5000,
        dailyConsumptionUnits: 1000,
        orderQuantityUnits: 5000,
        baseUnitPrice: 650,
        expeditePremiumPerUnit: 100,
        fixedExpediteCost: 0,
        downtimeCostPerHour: 50000,
        revisedArrivalHours: 172,
        expeditedArrivalHours: 100,
        safetyBufferHours: 4,
        customExpediteUnits: -1,
      })
    ).toThrow(DomainError);
  });

  it("builds Split Delivery PO, omits empty schedules, computes SHA-256 digest, and exports valid PDF", async () => {
    const plan = evaluateRescuePlan({
      currency: "INR",
      availableInventoryUnits: 5000,
      dailyConsumptionUnits: 1000,
      orderQuantityUnits: 5000,
      baseUnitPrice: 650,
      expeditePremiumPerUnit: 100,
      fixedExpediteCost: 0,
      downtimeCostPerHour: 50000,
      revisedArrivalHours: 172,
      expeditedArrivalHours: 100,
      safetyBufferHours: 4,
    });

    const pack = buildRecoveryPackDocument({
      receiptId: "RCP-TEST-01",
      orgId: "ORG-1",
      caseId: "CASE-ECU-BRK-884",
      componentId: "ECU-BRK-884",
      supplierId: "SUP-B",
      supplierName: "Bharat Precision Systems",
      generatedAtIso: "2026-12-21T00:00:00.000Z",
      policyVersion: "1.0.0",
      approvalVersion: 3,
      snapshotId: "SNAP-V3",
      evidenceVersions: { "EV-B-DEL": 1 },
      isSimulationOnly: false,
      baseUnitPrice: 650,
      expeditePremiumPerUnit: 100,
      expeditedArrivalHours: 100,
      revisedArrivalHours: 172,
      plan,
    });

    expect(pack.splitDeliveryPoDraft.schedules).toHaveLength(2);
    expect(pack.splitDeliveryPoDraft.schedules[0]?.quantityUnits).toBe(2334);
    expect(pack.splitDeliveryPoDraft.schedules[0]?.subtotal).toBe("1750500.00");
    expect(pack.splitDeliveryPoDraft.schedules[1]?.quantityUnits).toBe(2666);
    expect(pack.splitDeliveryPoDraft.schedules[1]?.subtotal).toBe("1732900.00");
    expect(pack.splitDeliveryPoDraft.totalAmount).toBe("3483400.00");
    expect(pack.financialJustification.expeditedQuantityReductionPct).toBe("53.32%");

    const digest = computeRecoveryPackDigest(pack);
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    const pdf = await renderRecoveryPackPdf(pack, digest);
    expect(pdf.toString("utf8", 0, 5)).toBe("%PDF-");
    expect(pdf.byteLength).toBeGreaterThan(2000);

    // Empty schedule omission for EXPEDITE_ALL (0 balance)
    const expAll = plan.strategies.find((s) => s.strategy === "EXPEDITE_ALL");
    const packAll = buildRecoveryPackDocument({
      receiptId: "RCP-TEST-ALL",
      orgId: "ORG-1",
      caseId: "CASE-ECU-BRK-884",
      componentId: "ECU-BRK-884",
      supplierId: "SUP-B",
      supplierName: "Bharat Precision Systems",
      generatedAtIso: "2026-12-21T00:00:00.000Z",
      policyVersion: "1.0.0",
      approvalVersion: 3,
      snapshotId: "SNAP-V3",
      evidenceVersions: { "EV-B-DEL": 1 },
      isSimulationOnly: true,
      baseUnitPrice: 650,
      expeditePremiumPerUnit: 100,
      expeditedArrivalHours: 100,
      revisedArrivalHours: 172,
      plan,
      selectedStrategy: expAll,
    });
    expect(packAll.splitDeliveryPoDraft.schedules).toHaveLength(1);
    expect(packAll.watermark).toBe("SIMULATION PREVIEW — DRAFT ONLY");

    // 9-day delay (revisedArrival=220h -> bridge 4,334, cap 3,100 -> shortfall 1,234, ~25.6h residual downtime)
    const nineDay = evaluateRescuePlan({
      currency: "INR",
      availableInventoryUnits: 5000,
      dailyConsumptionUnits: 1000,
      orderQuantityUnits: 5000,
      baseUnitPrice: 650,
      expeditePremiumPerUnit: 100,
      fixedExpediteCost: 0,
      downtimeCostPerHour: 50000,
      revisedArrivalHours: 220,
      expeditedArrivalHours: 100,
      safetyBufferHours: 4,
      availableEmergencyCapacityUnits: 3100,
      customExpediteUnits: 3100,
    });
    expect(nineDay.minimumSafeBridgeUnits).toBe(4334);
    expect(nineDay.shortfallUnits).toBe(1234);
    expect(nineDay.status).toBe("INFEASIBLE_UNDER_SAFETY_BUFFER");

    // Non-integer expedite quantity rejected
    expect(() =>
      evaluateRescuePlan({
        currency: "INR",
        availableInventoryUnits: 5000,
        dailyConsumptionUnits: 1000,
        orderQuantityUnits: 5000,
        baseUnitPrice: 650,
        expeditePremiumPerUnit: 100,
        fixedExpediteCost: 0,
        downtimeCostPerHour: 50000,
        revisedArrivalHours: 172,
        expeditedArrivalHours: 100,
        safetyBufferHours: 4,
        customExpediteUnits: 2334.5,
      })
    ).toThrow(DomainError);

    // ACCEPT_DELAY omits Schedule A, non-simulation watermark, Tamil glyph in PDF
    const acceptStrat = plan.strategies.find((s) => s.strategy === "ACCEPT_DELAY");
    const packDelay = buildRecoveryPackDocument({
      receiptId: "RCP-DELAY",
      orgId: "ORG-1",
      caseId: "CASE-ECU-BRK-884",
      componentId: "ECU-BRK-884",
      supplierId: "SUP-B",
      supplierName: "சென்னை பிரசிஷன் (Chennai Precision)",
      generatedAtIso: "2026-12-21T00:00:00.000Z",
      policyVersion: "1.0.0",
      approvalVersion: 3,
      snapshotId: "SNAP-V3",
      evidenceVersions: { "EV-B-DEL": 1 },
      isSimulationOnly: false,
      baseUnitPrice: 650,
      expeditePremiumPerUnit: 100,
      expeditedArrivalHours: 100,
      revisedArrivalHours: 172,
      plan,
      selectedStrategy: acceptStrat,
    });
    expect(packDelay.watermark).toBe("SIMULATED PROCUREMENT — DRAFT ONLY");
    expect(packDelay.splitDeliveryPoDraft.schedules).toHaveLength(1);
    expect(packDelay.splitDeliveryPoDraft.schedules[0]?.scheduleId).toBe("B");
    const tamilPdf = await renderRecoveryPackPdf(packDelay, computeRecoveryPackDigest(packDelay));
    expect(tamilPdf.toString("utf8", 0, 5)).toBe("%PDF-");
    expect(tamilPdf.byteLength).toBeGreaterThan(2000);

    // Multi-page Unicode PDF wrapping & pagination (long supplier name)
    const multiPagePack = {
      ...packDelay,
      supplierName: "★ " + Array.from({ length: 120 }, () => "Bharat Precision Systems Extended").join(" "),
    };
    const multiPdf = await renderRecoveryPackPdf(multiPagePack, computeRecoveryPackDigest(packDelay));
    expect(multiPdf.toString("utf8", 0, 5)).toBe("%PDF-");
    expect(multiPdf.byteLength).toBeGreaterThan(tamilPdf.byteLength);

    // Additional domain branches: EVIDENCE_REQUIRED (null capacity), INFEASIBLE (late emergency arrival),
    // unapproved preview pack (null approvalVersion/snapshotId), fractional currency, canonicalJson undefined/digest skip
    const evRequired = evaluateRescuePlan({
      currency: "INR",
      availableInventoryUnits: 5000,
      dailyConsumptionUnits: 1000,
      orderQuantityUnits: 5000,
      baseUnitPrice: 650,
      expeditePremiumPerUnit: 100,
      fixedExpediteCost: 0,
      downtimeCostPerHour: 50000,
      revisedArrivalHours: 172,
      expeditedArrivalHours: 100,
      safetyBufferHours: 4,
      availableEmergencyCapacityUnits: null,
    });
    expect(evRequired.status).toBe("FEASIBLE_PENDING_APPROVAL");

    const tightBuffer = evaluateRescuePlan({
      currency: "INR",
      availableInventoryUnits: 5000,
      dailyConsumptionUnits: 1000,
      orderQuantityUnits: 5000,
      baseUnitPrice: 650,
      expeditePremiumPerUnit: 100,
      fixedExpediteCost: 0,
      downtimeCostPerHour: 50000,
      revisedArrivalHours: 172,
      expeditedArrivalHours: 118,
      safetyBufferHours: 4,
      availableEmergencyCapacityUnits: 5000,
    });
    expect(tightBuffer.status).toBe("INFEASIBLE_UNDER_SAFETY_BUFFER");

    const infeasible = evaluateRescuePlan({
      currency: "INR",
      availableInventoryUnits: 1000,
      dailyConsumptionUnits: 1000,
      orderQuantityUnits: 5000,
      baseUnitPrice: 650,
      expeditePremiumPerUnit: 100,
      fixedExpediteCost: 0,
      downtimeCostPerHour: 50000,
      revisedArrivalHours: 172,
      expeditedArrivalHours: 100,
      safetyBufferHours: 4,
      availableEmergencyCapacityUnits: 5000,
    });
    expect(infeasible.status).toBe("INFEASIBLE");

    expect(formatIndianCurrencyText("NaN-text")).toBe("NaN-text");
    expect(formatIndianCurrencyText("650.50")).toBe("₹650.5");
    expect(canonicalJson({ a: 1, skip: undefined, sha256Digest: "abc" })).toBe('{"a":1}');

    const previewPack = buildRecoveryPackDocument({
      receiptId: "RCP-PREVIEW",
      orgId: "ORG-1",
      caseId: "CASE-ECU-BRK-884",
      componentId: "ECU-BRK-884",
      supplierId: "SUP-B",
      supplierName: "Bharat Precision Systems",
      generatedAtIso: "2026-12-21T00:00:00.000Z",
      policyVersion: "1.0.0",
      approvalVersion: null,
      snapshotId: null,
      evidenceVersions: {},
      isSimulationOnly: true,
      baseUnitPrice: 650.5,
      expeditePremiumPerUnit: 100,
      expeditedArrivalHours: 100,
      revisedArrivalHours: 172,
      plan: evRequired,
    });
    const previewPdf = await renderRecoveryPackPdf(previewPack, computeRecoveryPackDigest(previewPack));
    expect(previewPdf.toString("utf8", 0, 5)).toBe("%PDF-");
    expect(previewPdf.byteLength).toBeGreaterThan(2000);

    // Zero emergency capacity & zero order quantity branches + Decimal input + recommendedStrategy fallback
    const zeroCapPlan = evaluateRescuePlan({
      currency: "INR",
      availableInventoryUnits: new Decimal(5000),
      dailyConsumptionUnits: new Decimal(1000),
      orderQuantityUnits: 5000,
      baseUnitPrice: 650,
      expeditePremiumPerUnit: 100,
      fixedExpediteCost: 0,
      downtimeCostPerHour: 50000,
      revisedArrivalHours: 172,
      expeditedArrivalHours: 100,
      safetyBufferHours: 4,
      availableEmergencyCapacityUnits: 0,
    });
    expect(zeroCapPlan.status).toBe("INFEASIBLE_UNDER_SAFETY_BUFFER");

    const emptyStratPack = buildRecoveryPackDocument({
      receiptId: "RCP-EMPTY",
      orgId: "ORG-1",
      caseId: "CASE-ECU-BRK-884",
      componentId: "ECU-BRK-884",
      supplierId: "SUP-B",
      supplierName: "Bharat Precision Systems",
      generatedAtIso: "2026-12-21T00:00:00.000Z",
      policyVersion: "1.0.0",
      approvalVersion: null,
      snapshotId: null,
      evidenceVersions: {},
      isSimulationOnly: true,
      baseUnitPrice: 650,
      expeditePremiumPerUnit: 100,
      expeditedArrivalHours: 100,
      revisedArrivalHours: 172,
      plan: { ...zeroCapPlan, strategies: [] },
    });
    expect(emptyStratPack.splitDeliveryPoDraft.schedules).toHaveLength(2);
  }, 20_000);
});

const cfg = getConfig();
const hasMongo = Boolean(cfg.mongoUri);

describe.skipIf(!hasMongo)("Phase 4.6 — MongoDB Rescue & Recovery Pack Governance", () => {
  const dbName = `proofshift_p46_${randomUUID().slice(0, 8)}`;
  const orgId = `ORG-P46-${randomUUID().slice(0, 6)}`;
  let db: Db;

  const analyst: AuthenticatedSession = {
    sessionId: "S-AN",
    userId: "USR-AN-01",
    orgId,
    email: "an@p46.local",
    name: "Analyst",
    role: "ANALYST",
    expiresAt: new Date("2027-01-01T00:00:00.000Z"),
  };
  const manager: AuthenticatedSession = {
    ...analyst,
    sessionId: "S-MG",
    userId: "USR-MGR-01",
    role: "PROCUREMENT_MANAGER",
  };

  beforeAll(async () => {
    db = await getDb(dbName);
    await seedSyntheticDemoWorkspace(db, { orgId, resetExisting: true });
  }, 20_000);

  afterAll(async () => {
    if (hasMongo) await db.dropDatabase();
    await closeAllMongoClients();
  });

  it("persists Recovery Pack, verifies intact vs tampered vs superseded vs missing receipts", async () => {
    const analyzed = await analyzeCase(db, analyst, "CASE-ECU-BRK-884");
    await approveCaseDecision(db, manager, {
      caseId: "CASE-ECU-BRK-884",
      supplierId: "SUP-B",
      expectedVersion: analyzed.caseVersion,
      reason: "Approve SUP-B before generating recovery pack",
    });

    const rescue = await computeRescuePlanForCase(db, analyst, "CASE-ECU-BRK-884", "SUP-B", {
      revisedArrivalHours: 172,
    });
    expect(rescue.minimumSafeBridgeUnits).toBe(2334);

    const stored = await generateRecoveryPack(db, analyst, {
      caseId: "CASE-ECU-BRK-884",
      supplierId: "SUP-B",
      strategy: "MINIMUM_SAFE_BRIDGE",
    });
    expect((await exportRecoveryPackPdf(stored)).toString("utf8", 0, 5)).toBe("%PDF-");

    const okCheck = await verifyRecoveryPackReceipt(db, orgId, "CASE-ECU-BRK-884", {
      receiptId: stored.receiptId,
    });
    expect(okCheck.verified).toBe(true);
    expect(okCheck.label).toBe("Integrity verified against stored receipt");

    const tamperedCheck = await verifyRecoveryPackReceipt(db, orgId, "CASE-ECU-BRK-884", {
      receiptId: stored.receiptId,
      document: {
        ...stored.pack,
        supplierName: "Tampered Vendor",
      },
    });
    expect(tamperedCheck.verified).toBe(false);
    expect(tamperedCheck.label).toBe("Document differs from stored receipt");

    const missingCheck = await verifyRecoveryPackReceipt(db, orgId, "CASE-ECU-BRK-884", {
      receiptId: "RCP-DOES-NOT-EXIST",
    });
    expect(missingCheck.label).toBe("Verification unavailable");

    // Supersede snapshot in DB and verify historical label
    await db
      .collection("approval_snapshots")
      .updateMany({ orgId, caseId: "CASE-ECU-BRK-884" }, { $set: { status: "INVALIDATED" } });
    const supersededCheck = await verifyRecoveryPackReceipt(db, orgId, "CASE-ECU-BRK-884", {
      receiptId: stored.receiptId,
    });
    expect(supersededCheck.label).toBe("Historical receipt — approval superseded");

    const loaded = await getStoredRecoveryPack(db, orgId, "CASE-ECU-BRK-884", stored.receiptId);
    expect(loaded.receiptId).toBe(stored.receiptId);
    await expect(
      getStoredRecoveryPack(db, orgId, "CASE-ECU-BRK-884", "RCP-MISSING")
    ).rejects.toMatchObject({ status: 404 });
  }, 20_000);

  it("enforces rescue-service & recovery-pack-service governance (409/422, APPROVED/REOPENED/SIMULATION_ONLY)", async () => {
    // 1. APPROVED state -> Rescue plan status APPROVED
    const approvedPlan = await computeRescuePlanForCase(db, analyst, "CASE-ECU-BRK-884", undefined, {
      elapsedHours: 2,
    });
    expect(approvedPlan.status).toBe("APPROVED");

    // 2. Simulation override -> SIMULATION_ONLY
    const simPlan = await computeRescuePlanForCase(db, analyst, "CASE-ECU-BRK-884", "SUP-B", {
      overrideExpediteQty: 2400,
      expeditePremiumPerUnit: 100,
    });
    expect(simPlan.status).toBe("SIMULATION_ONLY");
    expect(simPlan.isSimulationOnly).toBe(true);

    // 3. Reopened state -> 409 REVIEW_HOLD_CONTRADICTION on authoritative pack, allowed on simulation pack
    await db
      .collection("recovery_cases")
      .updateOne({ orgId, caseId: "CASE-ECU-BRK-884" }, { $set: { state: "INVALIDATED_REOPENED" } });

    const reopenedPlan = await computeRescuePlanForCase(db, analyst, "CASE-ECU-BRK-884");
    expect(reopenedPlan.status).toBe("INVALIDATED_REOPENED");

    await expect(
      generateRecoveryPack(db, analyst, { caseId: "CASE-ECU-BRK-884", isSimulationOnly: false })
    ).rejects.toMatchObject({ status: 409, code: "REVIEW_HOLD_CONTRADICTION" });

    const simPack = await generateRecoveryPack(db, analyst, {
      caseId: "CASE-ECU-BRK-884",
      supplierId: "SUP-B",
      isSimulationOnly: true,
      elapsedHours: 2,
    });
    expect(simPack.pack.isSimulationOnly).toBe(true);

    // 4. Unapproved AWAITING_APPROVAL -> 409 APPROVAL_SNAPSHOT_REQUIRED
    await db
      .collection("recovery_cases")
      .updateOne({ orgId, caseId: "CASE-ECU-BRK-884" }, { $set: { state: "AWAITING_APPROVAL" } });
    await expect(
      generateRecoveryPack(db, analyst, { caseId: "CASE-ECU-BRK-884", isSimulationOnly: false })
    ).rejects.toMatchObject({ status: 409, code: "APPROVAL_SNAPSHOT_REQUIRED" });

    // 5. Client financial override in authoritative mode -> 422 CLIENT_FINANCIAL_OVERRIDE_FORBIDDEN
    await db
      .collection("recovery_cases")
      .updateOne({ orgId, caseId: "CASE-ECU-BRK-884" }, { $set: { state: "APPROVED" } });
    await expect(
      generateRecoveryPack(db, analyst, {
        caseId: "CASE-ECU-BRK-884",
        isSimulationOnly: false,
        expeditedArrivalHours: 200,
      })
    ).rejects.toMatchObject({ status: 422, code: "CLIENT_FINANCIAL_OVERRIDE_FORBIDDEN" });
  }, 20_000);
});
