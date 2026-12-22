import { describe, expect, it } from "vitest";
import { extractEvidenceOffline } from "../src/ai/offline-adapter.js";
import { validateExtractionOutput } from "../src/ai/validator.js";
import { buildCaseDependencyGraph } from "../src/domain/dependency-graph.js";
import { calculateFinancialImpact } from "../src/domain/financial.js";
import { processEvidenceUpdate } from "../src/domain/invalidation.js";
import { formatMoney } from "../src/domain/money.js";
import { processIncomingSupplierEmail } from "../src/domain/pipeline.js";
import {
  recordHumanApproval,
  transitionCase,
  type RecoveryCaseState,
} from "../src/domain/state-machine.js";
import type { Actor, EvidenceRecord, InventoryParams, SupplierProfile } from "../src/domain/types.js";

const T0 = "2026-12-21T00:00:00.000Z";
const T2 = "2026-12-21T02:00:00.000Z";

const inventory: InventoryParams = {
  componentId: "ECU-BRK-884",
  availableInventoryUnits: 5000,
  dailyConsumptionUnits: 1000,
  operatingHoursPerDay: 24,
  requiredQuantityUnits: 5000,
  approvalDurationHours: 2,
  safetyBufferHours: 4,
  incidentTimestampIso: T0,
  downtimeCostPerHour: 50000,
  revenueExposurePerUnit: 15000,
  currency: "INR",
  isSyntheticAssumption: true,
};

const supB: SupplierProfile = {
  id: "SUP-B",
  name: "Bharat Precision Systems",
  currency: "INR",
  unitPrice: 650,
  deliveryHours: 96,
  confirmedCapacityUnits: 5000,
  qualityCertStatus: "VERIFIED",
  priceStatus: "CONFIRMED",
  evidenceStatus: "VERIFIED",
  missingEvidenceFields: [],
  evidenceIds: ["EV-B-DEL"],
};

const supD: SupplierProfile = {
  id: "SUP-D",
  name: "Deccan Auto Parts",
  currency: "INR",
  unitPrice: 700,
  deliveryHours: 48,
  confirmedCapacityUnits: 5000,
  qualityCertStatus: "VERIFIED",
  priceStatus: "CONFIRMED",
  evidenceStatus: "VERIFIED",
  missingEvidenceFields: [],
  evidenceIds: ["EV-D-DEL"],
};

const manager: Actor = { id: "M1", name: "Mgr", role: "PROCUREMENT_MANAGER", authenticated: true };
const system: Actor = { id: "SYS", name: "Sys", role: "SYSTEM", authenticated: true };

function makeVerifiedCase(): RecoveryCaseState {
  const imp = calculateFinancialImpact({ inventory, supplier: supB, elapsedHours: 0, includeApprovalDelay: true });
  let s: RecoveryCaseState = {
    caseId: "CASE-884",
    state: "DRAFT",
    version: 0,
    policyVersion: "1.0.0",
    approvalSnapshots: [],
    auditLog: [],
    processedIdempotencyKeys: [],
  };
  s = transitionCase({ current: s, toState: "INVESTIGATING", actor: system, expectedVersion: 0, timestampIso: T0, reason: "Start" });
  s = transitionCase({ current: s, toState: "AWAITING_APPROVAL", actor: system, expectedVersion: 1, timestampIso: T0, reason: "Ready" });
  return recordHumanApproval({
    current: s,
    actor: manager,
    expectedVersion: 2,
    timestampIso: T0,
    reason: "Approve SUP-B",
    supplier: supB,
    inventory,
    currentEvidenceVersions: { "EV-B-DEL": 1 },
    trustedEvidenceRecords: [
      { id: "EV-B-DEL", caseId: "CASE-884", supplierId: "SUP-B", componentId: "ECU-BRK-884", field: "deliveryHours", value: 96, unit: "hours", status: "VERIFIED", sourceDocumentId: "DOC-0", sourceExcerpt: "4 days", observedAtIso: T0, version: 1, contentHash: "hb", isSyntheticAssumption: true },
    ],
    snapshot: {
      approvedSupplierId: "SUP-B",
      referencedEvidence: [
        { id: "EV-B-DEL", supplierId: "SUP-B", field: "deliveryHours", value: 96, version: 1, status: "VERIFIED" },
      ],
      financialSnapshot: {
        currency: "INR",
        procurementCost: formatMoney(imp.procurementCost),
        expeditingCost: "0.00",
        operationalLoss: "0.00",
        totalActualLoss: formatMoney(imp.totalActualLoss),
        revenueExposure: "0.00",
        arrivalHours: imp.arrivalHours.toString(),
        downtimeHours: imp.downtimeHours.toString(),
        shortageUnits: 0,
      },
    },
  });
}

describe("Phase 2.2 — Core Integrity Regressions", () => {
  it("#1 Supplier Evidence Binding: rejects Supplier C evidence when approving Supplier B & inconsistent financial snapshot", () => {
    const s: RecoveryCaseState = {
      caseId: "BIND-1",
      state: "AWAITING_APPROVAL",
      version: 1,
      policyVersion: "1.0.0",
      approvalSnapshots: [],
      auditLog: [],
      processedIdempotencyKeys: [],
    };
    const imp = calculateFinancialImpact({ inventory, supplier: supB, elapsedHours: 0, includeApprovalDelay: true });

    // Supplier C evidence used to approve Supplier B -> MUST FAIL
    expect(() => {
      recordHumanApproval({
        current: s,
        actor: manager,
        expectedVersion: 1,
        timestampIso: T0,
        reason: "Cross-supplier binding",
        supplier: supB,
        inventory,
        currentEvidenceVersions: { "EV-C-DEL": 1 },
        trustedEvidenceRecords: [
          { id: "EV-C-DEL", caseId: "BIND-1", supplierId: "SUP-C", componentId: "ECU-BRK-884", field: "deliveryHours", value: 48, unit: "hours", status: "VERIFIED", sourceDocumentId: "DOC-C", sourceExcerpt: "2 days", observedAtIso: T0, version: 1, contentHash: "hc", isSyntheticAssumption: true },
        ],
        snapshot: {
          approvedSupplierId: "SUP-B",
          referencedEvidence: [
            { id: "EV-C-DEL", supplierId: "SUP-C", field: "deliveryHours", value: 48, version: 1, status: "VERIFIED" },
          ],
          financialSnapshot: {
            currency: "INR",
            procurementCost: formatMoney(imp.procurementCost),
            expeditingCost: "0.00",
            operationalLoss: "0.00",
            totalActualLoss: formatMoney(imp.totalActualLoss),
            revenueExposure: "0.00",
            arrivalHours: imp.arrivalHours.toString(),
            downtimeHours: "0",
            shortageUnits: 0,
          },
        },
      });
    }).toThrow(/belongs to supplier|SUP-B/);

    // Missing authoritative evidence version -> MUST FAIL
    expect(() => {
      recordHumanApproval({
        current: s,
        actor: manager,
        expectedVersion: 1,
        timestampIso: T0,
        reason: "Missing version",
        supplier: supB,
        inventory,
        currentEvidenceVersions: {},
        trustedEvidenceRecords: [
          { id: "EV-B-DEL", caseId: "BIND-1", supplierId: "SUP-B", componentId: "ECU-BRK-884", field: "deliveryHours", value: 96, unit: "hours", status: "VERIFIED", sourceDocumentId: "DOC-B", sourceExcerpt: "4 days", observedAtIso: T0, version: 1, contentHash: "hb", isSyntheticAssumption: true },
        ],
        snapshot: {
          approvedSupplierId: "SUP-B",
          referencedEvidence: [
            { id: "EV-B-DEL", supplierId: "SUP-B", field: "deliveryHours", value: 96, version: 1, status: "VERIFIED" },
          ],
          financialSnapshot: {
            currency: "INR",
            procurementCost: formatMoney(imp.procurementCost),
            expeditingCost: "0.00",
            operationalLoss: "0.00",
            totalActualLoss: formatMoney(imp.totalActualLoss),
            revenueExposure: "0.00",
            arrivalHours: imp.arrivalHours.toString(),
            downtimeHours: "0",
            shortageUnits: 0,
          },
        },
      });
    }).toThrow(/authoritative evidence version/);

    // Inconsistent financial snapshot -> MUST FAIL
    expect(() => {
      recordHumanApproval({
        current: s,
        actor: manager,
        expectedVersion: 1,
        timestampIso: T0,
        reason: "Tampered financial snapshot",
        supplier: supB,
        inventory,
        currentEvidenceVersions: { "EV-B-DEL": 1 },
        trustedEvidenceRecords: [
          { id: "EV-B-DEL", caseId: "BIND-1", supplierId: "SUP-B", componentId: "ECU-BRK-884", field: "deliveryHours", value: 96, unit: "hours", status: "VERIFIED", sourceDocumentId: "DOC-B", sourceExcerpt: "4 days", observedAtIso: T0, version: 1, contentHash: "hb", isSyntheticAssumption: true },
        ],
        snapshot: {
          approvedSupplierId: "SUP-B",
          referencedEvidence: [
            { id: "EV-B-DEL", supplierId: "SUP-B", field: "deliveryHours", value: 96, version: 1, status: "VERIFIED" },
          ],
          financialSnapshot: {
            currency: "INR",
            procurementCost: "100.00",
            expeditingCost: "0.00",
            operationalLoss: "0.00",
            totalActualLoss: "100.00",
            revenueExposure: "0.00",
            arrivalHours: "98",
            downtimeHours: "0",
            shortageUnits: 0,
          },
        },
      });
    }).toThrow(/financial snapshot/i);
  });

  it("#2 Component Isolation: ECU-BRK-999 email does NOT invalidate ECU-BRK-884 approval", () => {
    const s = makeVerifiedCase();
    const ev: EvidenceRecord = {
      id: "EV-B-DEL",
      caseId: s.caseId,
      supplierId: "SUP-B",
      componentId: "ECU-BRK-884",
      field: "deliveryHours",
      value: 96,
      unit: "hours",
      status: "VERIFIED",
      sourceDocumentId: "DOC-0",
      sourceExcerpt: "4 days",
      observedAtIso: T0,
      version: 1,
      contentHash: "h0",
      isSyntheticAssumption: true,
    };
    const graph = buildCaseDependencyGraph({
      caseId: s.caseId,
      componentId: "ECU-BRK-884",
      suppliers: [supB, supD],
      evidenceRecords: [ev],
      recommendedSupplierId: "SUP-B",
      approvedSupplierId: "SUP-B",
      approvalSnapshotId: s.approvalSnapshots[0]?.snapshotId,
    });

    const otherCompEmail =
      "Subject: Revision\nFrom: Bharat Precision Systems\nDue to port congestion, lead time of 4 days for ECU-BRK-999 has been revised to 7 days.";
    const res = processIncomingSupplierEmail({
      sourceId: "EMAIL-999",
      rawEmail: otherCompEmail,
      supplierRegistry: { "SUP-B": supB.name, "SUP-D": supD.name },
      currentCase: s,
      graph,
      inventory,
      suppliers: [supB, supD],
      elapsedHours: 2,
      timestampIso: T2,
      idempotencyKey: "k-999",
      priorVersion: 1,
      priorObservedAtIso: T0,
      simulatedHumanVerified: true,
    });

    expect(res.revalidation?.status).toBe("UNRELATED_NO_CHANGE");
    expect(res.revalidation?.nextCase.state).toBe("APPROVED");
    expect(res.revalidation?.recalculatedImpact).toBeNull();
    expect(res.recommendedRecoverySupplierId).toBe("SUP-B");
  });

  it("#3 Missing Component: email without component_id enters human review with zero fallback or invalidation", () => {
    const s = makeVerifiedCase();
    const graph = buildCaseDependencyGraph({
      caseId: s.caseId,
      componentId: "ECU-BRK-884",
      suppliers: [supB, supD],
      evidenceRecords: [],
      recommendedSupplierId: "SUP-B",
      approvedSupplierId: "SUP-B",
      approvalSnapshotId: s.approvalSnapshots[0]?.snapshotId,
    });
    const noCompEmail =
      "From: Bharat Precision Systems\nDue to port congestion, lead time of 4 days has been revised to 7 days.";
    const res = processIncomingSupplierEmail({
      sourceId: "EMAIL-NOCOMP",
      rawEmail: noCompEmail,
      supplierRegistry: { "SUP-B": supB.name, "SUP-D": supD.name },
      currentCase: s,
      graph,
      inventory,
      suppliers: [supB, supD],
      elapsedHours: 2,
      timestampIso: T2,
      idempotencyKey: "k-nocomp",
      priorVersion: 1,
      priorObservedAtIso: T0,
      simulatedHumanVerified: true,
    });
    expect(res.extracted.component_id).toBeNull();
    expect(res.normalizedEvidence).toBeNull();
    expect(res.revalidation).toBeNull();
    expect(res.rerankedSuppliers).toEqual([]);
    expect(res.recommendedRecoverySupplierId).toBeNull();
  });

  it("#4 Semantic Evidence Grounding: rejects quantity-as-price (2000 as unit_price) and price-as-quantity", () => {
    const rawDoc = "We can supply 2,000 confirmed units of ECU-BRK-884 at ₹610 per unit.";
    const reg = { "SUP-B": "Bharat Precision Systems" };
    const base = extractEvidenceOffline({
      source_id: "EMAIL-SEM",
      document_type: "SUPPLIER_EMAIL",
      supplier_registry: reg,
      required_fields: ["component_id", "unit_price", "confirmed_capacity_units"],
      document: rawDoc,
    });

    // Quantity 2000 substituted as unit_price with FULL source excerpt
    const qtyAsPrice = {
      ...base,
      unit_price: 2000,
      evidence: base.evidence.map((e) =>
        e.field === "unit_price"
          ? { ...e, normalized_value: 2000, source_excerpt: rawDoc }
          : e
      ),
    };
    const r1 = validateExtractionOutput(qtyAsPrice, {
      sourceId: "EMAIL-SEM",
      registry: reg,
      rawDocument: rawDoc,
    });
    expect(r1.valid).toBe(false);
    expect(r1.issues.some((i) => i.code === "SEMANTIC_FIELD_MISMATCH")).toBe(true);

    // Price 610 substituted as confirmed_capacity_units
    const priceAsQty = {
      ...base,
      confirmed_capacity_units: 610,
      evidence: base.evidence.map((e) =>
        e.field === "confirmed_capacity_units"
          ? { ...e, normalized_value: 610, source_excerpt: rawDoc }
          : e
      ),
    };
    const r2 = validateExtractionOutput(priceAsQty, {
      sourceId: "EMAIL-SEM",
      registry: reg,
      rawDocument: rawDoc,
    });
    expect(r2.valid).toBe(false);
    expect(r2.issues.some((i) => i.code === "SEMANTIC_FIELD_MISMATCH")).toBe(true);

    // Non-numeric / other field excerpt & days-as-capacity rejection
    const daysAsCap = {
      ...base,
      confirmed_capacity_units: 610,
      revised_lead_time_days: 2000,
      evidence: [
        ...base.evidence.filter((e) => e.field === "component_id" || e.field === "unit_price"),
        {
          field: "revised_lead_time_days",
          normalized_value: 2000,
          original_value: "2,000",
          unit: "days",
          source_id: "EMAIL-SEM",
          source_excerpt: rawDoc,
          page_number: null,
          classification: "EXPLICIT" as const,
          human_review_required: false,
        },
      ],
    };
    const r3 = validateExtractionOutput(daysAsCap, {
      sourceId: "EMAIL-SEM",
      registry: reg,
      rawDocument: rawDoc,
    });
    expect(r3.valid).toBe(false);
    expect(r3.issues.some((i) => i.code === "SEMANTIC_FIELD_MISMATCH")).toBe(true);
  });

  it("#5 Stale Evidence Consistency: STALE_IGNORED must NOT rerank suppliers using rejected delivery data", () => {
    const s = makeVerifiedCase();
    const graph = buildCaseDependencyGraph({
      caseId: s.caseId,
      componentId: "ECU-BRK-884",
      suppliers: [supB, supD],
      evidenceRecords: [
        {
          id: "EV-B-DEL",
          caseId: s.caseId,
          supplierId: "SUP-B",
          componentId: "ECU-BRK-884",
          field: "deliveryHours",
          value: 96,
          unit: "hours",
          status: "VERIFIED",
          sourceDocumentId: "DOC-0",
          sourceExcerpt: "4 days",
          observedAtIso: T2,
          version: 2,
          contentHash: "h0",
          isSyntheticAssumption: true,
        },
      ],
      recommendedSupplierId: "SUP-B",
      approvedSupplierId: "SUP-B",
      approvalSnapshotId: s.approvalSnapshots[0]?.snapshotId,
    });

    // Stale email arriving with older timestamp T0 (priorObservedAtIso = T2) and 10-day delay
    const staleEmail =
      "From: Bharat Precision Systems\nDue to congestion, lead time of 4 days for ECU-BRK-884 has been revised to 10 days.";
    const res = processIncomingSupplierEmail({
      sourceId: "EMAIL-STALE",
      rawEmail: staleEmail,
      supplierRegistry: { "SUP-B": supB.name, "SUP-D": supD.name },
      currentCase: s,
      graph,
      inventory,
      suppliers: [supB, supD],
      elapsedHours: 2,
      timestampIso: T0,
      idempotencyKey: "k-stale",
      priorVersion: 2,
      priorObservedAtIso: T2,
      simulatedHumanVerified: true,
    });

    expect(res.revalidation?.status).toBe("STALE_IGNORED");
    // Must preserve valid SUP-B (96h, ₹3,250,000), NOT switch to SUP-D using rejected 10-day delay!
    expect(res.recommendedRecoverySupplierId).toBe("SUP-B");
    const supBRerank = res.rerankedSuppliers.find((r) => r.supplierId === "SUP-B");
    expect(supBRerank?.totalActualLoss.toFixed(2)).toBe("3250000.00");

    // Duplicate email in pipeline preserves prior valid state
    const prevCase = res.revalidation?.nextCase;
    expect(prevCase).toBeDefined();
    if (!prevCase) return;
    const dupRes = processIncomingSupplierEmail({
      sourceId: "EMAIL-STALE",
      rawEmail: staleEmail,
      supplierRegistry: { "SUP-B": supB.name, "SUP-D": supD.name },
      currentCase: prevCase,
      graph,
      inventory,
      suppliers: [supB, supD],
      elapsedHours: 2,
      timestampIso: T0,
      idempotencyKey: "k-stale",
      priorVersion: 2,
      priorObservedAtIso: T2,
      simulatedHumanVerified: true,
    });
    expect(dupRes.recommendedRecoverySupplierId).toBe("SUP-B");

    // Pipeline when supplier is in registry but not in active case suppliers list
    const missingFromList = processIncomingSupplierEmail({
      sourceId: "EMAIL-NOT-IN-CASE",
      rawEmail: staleEmail,
      supplierRegistry: { "SUP-B": supB.name },
      currentCase: s,
      graph,
      inventory,
      suppliers: [supD],
      elapsedHours: 2,
      timestampIso: T2,
      idempotencyKey: "k-not-in-list",
      priorVersion: 1,
      priorObservedAtIso: T0,
      simulatedHumanVerified: true,
    });
    expect(missingFromList.recommendedRecoverySupplierId).toBe("SUP-D");

    // Direct invalidation.ts component isolation test
    const directOtherComp = processEvidenceUpdate({
      currentCase: s,
      graph,
      inventory,
      timestampIso: T2,
      update: {
        idempotencyKey: "k-direct-999",
        elapsedHours: 2,
        evidence: {
          id: "EV-999",
          caseId: s.caseId,
          supplierId: "SUP-B",
          componentId: "ECU-BRK-999",
          field: "deliveryHours",
          value: 240,
          unit: "hours",
          status: "VERIFIED",
          sourceDocumentId: "DOC-999",
          sourceExcerpt: "10 days",
          observedAtIso: T2,
          version: 3,
          contentHash: "h-999",
          isSyntheticAssumption: true,
        },
      },
    });
    expect(directOtherComp.status).toBe("UNRELATED_NO_CHANGE");
    expect(directOtherComp.nextCase.state).toBe("APPROVED");
  });

  it("#1b Trusted evidence record & EXECUTED dependency revalidation checks", () => {
    const trustedRec: EvidenceRecord = {
      id: "EV-B-DEL",
      caseId: "CASE-884",
      supplierId: "SUP-B",
      componentId: "ECU-BRK-884",
      field: "deliveryHours",
      value: 96,
      unit: "hours",
      status: "VERIFIED",
      sourceDocumentId: "DOC-0",
      sourceExcerpt: "4 days",
      observedAtIso: T0,
      version: 1,
      contentHash: "h0",
      isSyntheticAssumption: true,
    };
    const imp = calculateFinancialImpact({ inventory, supplier: supB, elapsedHours: 0, includeApprovalDelay: true });
    const base: RecoveryCaseState = {
      caseId: "CASE-884",
      state: "AWAITING_APPROVAL",
      version: 1,
      policyVersion: "1.0.0",
      approvalSnapshots: [],
      auditLog: [],
      processedIdempotencyKeys: [],
    };
    const snapPayload = {
      approvedSupplierId: "SUP-B",
      referencedEvidence: [
        { id: "EV-B-DEL", supplierId: "SUP-B", field: "deliveryHours", value: 96, version: 1, status: "VERIFIED" as const },
      ],
      financialSnapshot: {
        currency: "INR",
        procurementCost: formatMoney(imp.procurementCost),
        expeditingCost: "0.00",
        operationalLoss: "0.00",
        totalActualLoss: formatMoney(imp.totalActualLoss),
        revenueExposure: "0.00",
        arrivalHours: imp.arrivalHours.toString(),
        downtimeHours: "0",
        shortageUnits: 0,
      },
    };

    // Wrong component in trusted records -> rejected
    expect(() => {
      recordHumanApproval({
        current: base,
        actor: manager,
        expectedVersion: 1,
        timestampIso: T0,
        reason: "Wrong comp in trusted",
        supplier: supB,
        inventory,
        currentEvidenceVersions: { "EV-B-DEL": 1 },
        trustedEvidenceRecords: [{ ...trustedRec, componentId: "ECU-BRK-999" }],
        snapshot: snapPayload,
      });
    }).toThrow(/authoritative repository records/);

    // Valid trusted records -> approved, then EXECUTED rejects stale version
    const approved = recordHumanApproval({
      current: base,
      actor: manager,
      expectedVersion: 1,
      timestampIso: T0,
      reason: "Trusted approve",
      supplier: supB,
      inventory,
      currentEvidenceVersions: { "EV-B-DEL": 1 },
      trustedEvidenceRecords: [trustedRec],
      snapshot: snapPayload,
    });
    expect(() => {
      transitionCase({
        current: approved,
        toState: "EXECUTED",
        actor: manager,
        expectedVersion: approved.version,
        timestampIso: T2,
        reason: "Stale at execution",
        currentEvidenceVersions: { "EV-B-DEL": 2 },
      });
    }).toThrow(/does not match current version/);
    expect(() => {
      transitionCase({
        current: approved,
        toState: "EXECUTED",
        actor: manager,
        expectedVersion: approved.version,
        timestampIso: T2,
        reason: "Missing at execution",
        currentEvidenceVersions: {},
      });
    }).toThrow(/Missing authoritative evidence version/);

    const executed = transitionCase({
      current: approved,
      toState: "EXECUTED",
      actor: manager,
      expectedVersion: approved.version,
      timestampIso: T2,
      reason: "Valid execute",
      currentEvidenceVersions: { "EV-B-DEL": 1 },
    });
    expect(executed.state).toBe("EXECUTED");

    // Cross-supplier evidence in tampered snapshot blocked at EXECUTED
    const baseSnap = approved.approvalSnapshots[0];
    expect(baseSnap).toBeDefined();
    if (!baseSnap) return;
    const tamperedSnap = Object.freeze({
      ...baseSnap,
      referencedEvidence: Object.freeze([
        Object.freeze({
          id: "EV-C",
          supplierId: "SUP-C",
          field: "deliveryHours",
          value: 48,
          version: 1,
          status: "VERIFIED" as const,
        }),
      ]),
    });
    expect(() => {
      transitionCase({
        current: { ...approved, approvalSnapshots: [tamperedSnap] },
        toState: "EXECUTED",
        actor: manager,
        expectedVersion: approved.version,
        timestampIso: T2,
        reason: "Tampered supplier",
        currentEvidenceVersions: { "EV-C": 1 },
      });
    }).toThrow(/belongs to supplier/);
  });
});
