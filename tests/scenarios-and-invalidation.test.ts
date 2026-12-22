import { describe, expect, it } from "vitest";
import { EvidenceDependencyGraph } from "../src/domain/dependency-graph.js";
import { calculateDecisionDeadline } from "../src/domain/deadline.js";
import { calculateFinancialImpact } from "../src/domain/financial.js";
import { processEvidenceUpdate } from "../src/domain/invalidation.js";
import { formatMoney } from "../src/domain/money.js";
import {
  recordHumanApproval,
  transitionCase,
  type RecoveryCaseState,
} from "../src/domain/state-machine.js";
import { evaluateValueOfInformation } from "../src/domain/voi.js";
import type { Actor, InventoryParams, SupplierProfile } from "../src/domain/types.js";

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

const supA: SupplierProfile = {
  id: "SUP-A",
  name: "Apex Precision",
  currency: "INR",
  unitPrice: 500,
  deliveryHours: 72,
  confirmedCapacityUnits: 5000,
  qualityCertStatus: "MISSING",
  priceStatus: "CONFIRMED",
  evidenceStatus: "UNVERIFIED",
  missingEvidenceFields: ["qualityCert"],
  evidenceIds: ["EV-A"],
};

const supB: SupplierProfile = {
  id: "SUP-B",
  name: "Bharat Motors Supply",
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

const supC: SupplierProfile = {
  id: "SUP-C",
  name: "Coromandel Components",
  currency: "INR",
  unitPrice: 450,
  deliveryHours: 48,
  confirmedCapacityUnits: null,
  qualityCertStatus: "VERIFIED",
  priceStatus: "CONFIRMED",
  evidenceStatus: "UNVERIFIED",
  missingEvidenceFields: ["capacityUnits"],
  evidenceIds: ["EV-C"],
};

const manager: Actor = { id: "MGR-1", name: "Plant Manager", role: "PROCUREMENT_MANAGER", authenticated: true };
const aiActor: Actor = { id: "AI-1", name: "Gemini Extractor", role: "AI", authenticated: true };
const unauthManager: Actor = { id: "MGR-2", name: "Fake", role: "PROCUREMENT_MANAGER", authenticated: false };
const analyst: Actor = { id: "AN-1", name: "Analyst", role: "SUPPLY_CHAIN_ANALYST", authenticated: true };
const system: Actor = { id: "SYS", name: "Engine", role: "SYSTEM", authenticated: true };

function buildApprovedCase(): { state: RecoveryCaseState; graph: EvidenceDependencyGraph } {
  const impact = calculateFinancialImpact({ inventory, supplier: supB, elapsedHours: 0, includeApprovalDelay: true });
  let s: RecoveryCaseState = {
    caseId: "CASE-884",
    state: "DRAFT",
    version: 0,
    policyVersion: "1.0.0",
    approvalSnapshots: [],
    auditLog: [],
    processedIdempotencyKeys: [],
  };
  s = transitionCase({ current: s, toState: "INVESTIGATING", actor: system, expectedVersion: s.version, timestampIso: T0, reason: "Start" });
  s = transitionCase({ current: s, toState: "AWAITING_APPROVAL", actor: system, expectedVersion: s.version, timestampIso: T0, reason: "Ready" });
  const trustedRecords = [
    { id: "EV-B-DEL", caseId: "CASE-884", supplierId: "SUP-B", componentId: "ECU-BRK-884", field: "deliveryHours" as const, value: 96, unit: "hours", status: "VERIFIED" as const, sourceDocumentId: "DOC-B", sourceExcerpt: "4 days", observedAtIso: T0, version: 1, contentHash: "h1", isSyntheticAssumption: true },
    { id: "EV-B-PRICE", caseId: "CASE-884", supplierId: "SUP-B", componentId: "ECU-BRK-884", field: "unitPrice" as const, value: 650, unit: "INR/unit", status: "VERIFIED" as const, sourceDocumentId: "DOC-B", sourceExcerpt: "650", observedAtIso: T0, version: 1, contentHash: "h2", isSyntheticAssumption: true },
  ];
  s = recordHumanApproval({
    current: s,
    actor: manager,
    expectedVersion: s.version,
    timestampIso: T0,
    reason: "Approve SUP-B",
    supplier: supB,
    inventory,
    currentEvidenceVersions: { "EV-B-DEL": 1, "EV-B-PRICE": 1 },
    trustedEvidenceRecords: trustedRecords,
    snapshot: {
      approvedSupplierId: "SUP-B",
      referencedEvidence: [
        { id: "EV-B-DEL", supplierId: "SUP-B", field: "deliveryHours", value: 96, version: 1, status: "VERIFIED" },
        { id: "EV-B-PRICE", supplierId: "SUP-B", field: "unitPrice", value: 650, version: 1, status: "VERIFIED" },
      ],
      financialSnapshot: {
        currency: "INR",
        procurementCost: formatMoney(impact.procurementCost),
        expeditingCost: formatMoney(impact.expeditingCost),
        operationalLoss: formatMoney(impact.downtimeCost),
        totalActualLoss: formatMoney(impact.totalActualLoss),
        revenueExposure: formatMoney(impact.revenueExposure),
        arrivalHours: impact.arrivalHours.toString(),
        downtimeHours: impact.downtimeHours.toString(),
        shortageUnits: impact.shortageUnits,
      },
    },
  });

  const graph = new EvidenceDependencyGraph();
  graph.addNode({ id: "EV-B-DEL", kind: "VERIFIED_EVIDENCE", label: "96h", version: 1, caseId: "CASE-884", componentId: "ECU-BRK-884", supplierId: "SUP-B", field: "deliveryHours", value: 96, status: "ACTIVE" });
  graph.addNode({ id: "APP-B", kind: "APPROVAL", label: "Approval B", version: 1, caseId: "CASE-884", componentId: "ECU-BRK-884", status: "ACTIVE" });
  graph.addEdge("EV-B-DEL", "APP-B");
  return { state: s, graph };
}

describe("Phase 2.11 — Scenarios S1–S11 Independent Verification", () => {
  it("S1: SUP-C capacity evidence has Net VoI = 690,000; SUP-A = 360,000", () => {
    const voi = evaluateValueOfInformation({
      inventory,
      suppliers: [supA, supB, supC],
      elapsedHours: 0,
      remainingDecisionHours: calculateDecisionDeadline({ inventory, fallbackSupplier: supB, currentTimestampIso: T0 }).remainingDecisionHours,
      candidates: [
        {
          requestId: "REQ-C",
          supplierId: "SUP-C",
          missingField: "capacityUnits",
          responseHours: 4,
          evidenceAcquisitionCost: 10000,
          isSyntheticAssumption: true,
          outcomes: [
            { label: "Confirm", probability: "0.7", updatedSupplier: { ...supC, confirmedCapacityUnits: 5000, evidenceStatus: "VERIFIED", missingEvidenceFields: [] } },
            { label: "Fail", probability: "0.3", isInconclusive: true },
          ],
        },
        {
          requestId: "REQ-A",
          supplierId: "SUP-A",
          missingField: "qualityCert",
          responseHours: 6,
          evidenceAcquisitionCost: 15000,
          isSyntheticAssumption: true,
          outcomes: [
            { label: "Confirm", probability: "0.5", updatedSupplier: { ...supA, qualityCertStatus: "VERIFIED", evidenceStatus: "VERIFIED", missingEvidenceFields: [] } },
            { label: "Fail", probability: "0.5", isInconclusive: true },
          ],
        },
      ],
    });
    expect(voi.recommendedAction).toBe("REQUEST_EVIDENCE");
    expect(voi.topRequest?.supplierId).toBe("SUP-C");
    expect(voi.rankedRequests[0]?.netVoI.toFixed(2)).toBe("690000.00");
    expect(voi.rankedRequests[1]?.netVoI.toFixed(2)).toBe("360000.00");
  });

  it("S2: SUP-A Net VoI = 585,000 beats SUP-C = -10,000", () => {
    const voi = evaluateValueOfInformation({
      inventory,
      suppliers: [supA, supB, supC],
      elapsedHours: 0,
      remainingDecisionHours: calculateDecisionDeadline({ inventory, fallbackSupplier: supB, currentTimestampIso: T0 }).remainingDecisionHours,
      candidates: [
        {
          requestId: "REQ-A",
          supplierId: "SUP-A",
          missingField: "qualityCert",
          responseHours: 5,
          evidenceAcquisitionCost: 15000,
          isSyntheticAssumption: true,
          outcomes: [
            { label: "Confirm", probability: "0.8", updatedSupplier: { ...supA, qualityCertStatus: "VERIFIED", evidenceStatus: "VERIFIED", missingEvidenceFields: [] } },
            { label: "Fail", probability: "0.2", isInconclusive: true },
          ],
        },
        {
          requestId: "REQ-C",
          supplierId: "SUP-C",
          missingField: "capacityUnits",
          responseHours: 4,
          evidenceAcquisitionCost: 60000,
          isSyntheticAssumption: true,
          outcomes: [
            { label: "Confirm", probability: "0.05", updatedSupplier: { ...supC, confirmedCapacityUnits: 5000, evidenceStatus: "VERIFIED", missingEvidenceFields: [] } },
            { label: "Fail", probability: "0.95", isInconclusive: true },
          ],
        },
      ],
    });
    expect(voi.topRequest?.supplierId).toBe("SUP-A");
    expect(voi.rankedRequests[0]?.netVoI.toFixed(2)).toBe("585000.00");
    expect(voi.rankedRequests[1]?.netVoI.toFixed(2)).toBe("-10000.00");
  });

  it("S3: All negative Net VoI triggers ACT_ON_BASELINE", () => {
    const voi = evaluateValueOfInformation({
      inventory,
      suppliers: [supA, supB, supC],
      elapsedHours: 0,
      remainingDecisionHours: calculateDecisionDeadline({ inventory, fallbackSupplier: supB, currentTimestampIso: T0 }).remainingDecisionHours,
      candidates: [
        {
          requestId: "REQ-C",
          supplierId: "SUP-C",
          missingField: "capacityUnits",
          responseHours: 4,
          evidenceAcquisitionCost: 75000,
          isSyntheticAssumption: true,
          outcomes: [
            { label: "Confirm", probability: "0.05", updatedSupplier: { ...supC, confirmedCapacityUnits: 5000, evidenceStatus: "VERIFIED", missingEvidenceFields: [] } },
            { label: "Fail", probability: "0.95", isInconclusive: true },
          ],
        },
      ],
    });
    expect(voi.recommendedAction).toBe("ACT_ON_BASELINE");
    expect(voi.baselineSupplierId).toBe("SUP-B");
  });

  it("S4: No feasible fallback triggers ESCALATE", () => {
    const voi = evaluateValueOfInformation({
      inventory,
      suppliers: [supA, supC],
      elapsedHours: 0,
      remainingDecisionHours: null,
      candidates: [],
    });
    expect(voi.recommendedAction).toBe("ESCALATE");
  });

  it("S5: Late action at t=28h causes 126h arrival, 6h downtime, INR 300,000 loss", () => {
    const dl = calculateDecisionDeadline({
      inventory,
      fallbackSupplier: supB,
      currentTimestampIso: "2026-12-22T04:00:00.000Z", // t=28h
      counterfactualOrderAtElapsedHours: 28,
    });
    expect(dl.status).toBe("DEADLINE_EXPIRED");
    expect(dl.counterfactualLateArrivalHours?.toString()).toBe("126");
    expect(dl.counterfactualLateDowntimeHours?.toString()).toBe("6");

    const lateImpact = calculateFinancialImpact({
      inventory,
      supplier: supB,
      elapsedHours: 28,
      includeApprovalDelay: true,
    });
    expect(lateImpact.downtimeCost.toFixed(2)).toBe("300000.00");
  });

  it("S6, S7, S8, S9, S10, S11: Approval snapshot, invalidation, idempotency, isolation, executed escalation", () => {
    const { state, graph } = buildApprovedCase();
    // S6 immutable snapshot
    expect(state.state).toBe("APPROVED");
    expect(Object.isFrozen(state.approvalSnapshots[0])).toBe(true);

    // S10 unrelated update leaves approval untouched
    const unrelated = processEvidenceUpdate({
      currentCase: state,
      graph,
      inventory,
      timestampIso: T2,
      update: {
        idempotencyKey: "evt-unrelated",
        elapsedHours: 2,
        evidence: {
          id: "EV-X",
          caseId: state.caseId,
          supplierId: "SUP-X",
          componentId: "ECU-BRK-884",
          field: "other",
          value: "Brochure",
          unit: null,
          status: "VERIFIED",
          sourceDocumentId: "DOC-X",
          sourceExcerpt: "Brochure",
          observedAtIso: T2,
          version: 1,
          contentHash: "hash-x",
          isSyntheticAssumption: false,
        },
      },
    });
    expect(unrelated.status).toBe("UNRELATED_NO_CHANGE");
    expect(unrelated.nextCase.state).toBe("APPROVED");

    // S7 + S8: SUP-B 4d -> 7d invalidates & recalculates exact math
    const reval = processEvidenceUpdate({
      currentCase: unrelated.nextCase,
      graph,
      inventory,
      timestampIso: T2,
      priorObservedAtIso: T0,
      priorVersion: 1,
      update: {
        idempotencyKey: "evt-sup-b-168",
        elapsedHours: 2,
        updatedSupplier: { ...supB, deliveryHours: 168 },
        evidence: {
          id: "EV-B-DEL-V2",
          caseId: state.caseId,
          supplierId: "SUP-B",
          componentId: "ECU-BRK-884",
          field: "deliveryHours",
          value: 168,
          unit: "hours",
          status: "VERIFIED",
          sourceDocumentId: "EMAIL-001",
          sourceExcerpt: "revised to 7 days",
          observedAtIso: T2,
          version: 2,
          contentHash: "hash-b-168",
          isSyntheticAssumption: true,
        },
      },
    });
    expect(reval.status).toBe("INVALIDATED_REOPENED");
    expect(reval.nextCase.state).toBe("INVALIDATED_REOPENED");
    expect(reval.nextCase.approvalSnapshots[0]?.status).toBe("INVALIDATED");
    expect(reval.recalculatedImpact?.arrivalHours.toString()).toBe("170");
    expect(reval.recalculatedImpact?.downtimeHours.toString()).toBe("50");
    expect(reval.recalculatedImpact?.shortageUnits).toBe(2083);
    expect(reval.recalculatedImpact?.downtimeCost.toFixed(2)).toBe("2500000.00");
    expect(reval.recalculatedImpact?.totalActualLoss.toFixed(2)).toBe("5750000.00");
    expect(reval.recalculatedImpact?.revenueExposure.toFixed(2)).toBe("31245000.00");

    // S9 duplicate update is idempotent
    const dup = processEvidenceUpdate({
      currentCase: reval.nextCase,
      graph,
      inventory,
      timestampIso: T2,
      update: {
        idempotencyKey: "evt-sup-b-168",
        elapsedHours: 2,
        updatedSupplier: { ...supB, deliveryHours: 168 },
        evidence: {
          id: "EV-B-DEL-V2",
          caseId: state.caseId,
          supplierId: "SUP-B",
          componentId: "ECU-BRK-884",
          field: "deliveryHours",
          value: 168,
          unit: "hours",
          status: "VERIFIED",
          sourceDocumentId: "EMAIL-001",
          sourceExcerpt: "revised to 7 days",
          observedAtIso: T2,
          version: 2,
          contentHash: "hash-b-168",
          isSyntheticAssumption: true,
        },
      },
    });
    expect(dup.status).toBe("DUPLICATE_IGNORED");
    expect(dup.nextCase.auditLog.length).toBe(reval.nextCase.auditLog.length);

    // S11 executed agreement escalates without silent revert
    const execSetup = buildApprovedCase();
    const executed = transitionCase({
      current: execSetup.state,
      toState: "EXECUTED",
      actor: manager,
      expectedVersion: execSetup.state.version,
      timestampIso: T0,
      reason: "PO issued",
      currentEvidenceVersions: { "EV-B-DEL": 1, "EV-B-PRICE": 1 },
    });
    const esc = processEvidenceUpdate({
      currentCase: executed,
      graph: execSetup.graph,
      inventory,
      timestampIso: T2,
      priorObservedAtIso: T0,
      priorVersion: 1,
      update: {
        idempotencyKey: "evt-exec-168",
        elapsedHours: 2,
        updatedSupplier: { ...supB, deliveryHours: 168 },
        evidence: {
          id: "EV-B-EXEC-V2",
          caseId: executed.caseId,
          supplierId: "SUP-B",
          componentId: "ECU-BRK-884",
          field: "deliveryHours",
          value: 168,
          unit: "hours",
          status: "VERIFIED",
          sourceDocumentId: "EMAIL-001",
          sourceExcerpt: "revised to 7 days",
          observedAtIso: T2,
          version: 2,
          contentHash: "hash-exec-168",
          isSyntheticAssumption: true,
        },
      },
    });
    expect(esc.status).toBe("EXECUTED_ESCALATED");
    expect(esc.nextCase.state).toBe("ESCALATED");
    expect(esc.nextCase.approvalSnapshots[0]?.status).toBe("ESCALATED");
  });

  it("security: blocks AI, unauthenticated, insufficient role, stale version, invalid transition, and stale evidence", () => {
    const { state, graph } = buildApprovedCase();
    // Fresh awaiting state
    const s: RecoveryCaseState = {
      caseId: "SEC-1",
      state: "AWAITING_APPROVAL",
      version: 1,
      policyVersion: "1.0.0",
      approvalSnapshots: [],
      auditLog: [],
      processedIdempotencyKeys: [],
    };
    expect(() =>
      transitionCase({ current: s, toState: "APPROVED", actor: manager, expectedVersion: 1, timestampIso: T0, reason: "Direct bypass" })
    ).toThrow(/forbidden/);
    const dummySnap = {
      approvedSupplierId: "SUP-B",
      referencedEvidence: [
        { id: "EV-B-DEL", supplierId: "SUP-B", field: "deliveryHours", value: 96, version: 1, status: "VERIFIED" as const },
      ],
      financialSnapshot: {
        currency: "INR",
        procurementCost: "3250000.00",
        expeditingCost: "0.00",
        operationalLoss: "0.00",
        totalActualLoss: "3250000.00",
        revenueExposure: "0.00",
        arrivalHours: "98",
        downtimeHours: "0",
        shortageUnits: 0,
      },
    };
    const trustedDummy = [
      { id: "EV-B-DEL", caseId: "SEC-1", supplierId: "SUP-B", componentId: "ECU-BRK-884", field: "deliveryHours" as const, value: 96, unit: "hours", status: "VERIFIED" as const, sourceDocumentId: "DOC-B", sourceExcerpt: "4 days", observedAtIso: T0, version: 1, contentHash: "h1", isSyntheticAssumption: true },
    ];
    expect(() =>
      recordHumanApproval({ current: s, actor: aiActor, expectedVersion: 1, timestampIso: T0, reason: "AI try", supplier: supB, inventory, currentEvidenceVersions: { "EV-B-DEL": 1 }, trustedEvidenceRecords: trustedDummy, snapshot: dummySnap })
    ).toThrow(/UNAUTHORIZED_ROLE|forbidden/);
    expect(() =>
      recordHumanApproval({ current: s, actor: unauthManager, expectedVersion: 1, timestampIso: T0, reason: "Unauth", supplier: supB, inventory, currentEvidenceVersions: { "EV-B-DEL": 1 }, trustedEvidenceRecords: trustedDummy, snapshot: dummySnap })
    ).toThrow(/not authenticated/);
    expect(() =>
      recordHumanApproval({ current: s, actor: analyst, expectedVersion: 1, timestampIso: T0, reason: "Wrong role", supplier: supB, inventory, currentEvidenceVersions: { "EV-B-DEL": 1 }, trustedEvidenceRecords: trustedDummy, snapshot: dummySnap })
    ).toThrow(/lacks approval authority/);
    expect(() =>
      recordHumanApproval({ current: s, actor: manager, expectedVersion: 99, timestampIso: T0, reason: "Stale", supplier: supB, inventory, currentEvidenceVersions: { "EV-B-DEL": 1 }, trustedEvidenceRecords: trustedDummy, snapshot: dummySnap })
    ).toThrow(/Stale version/);
    expect(() =>
      transitionCase({ current: s, toState: "EXECUTED", actor: manager, expectedVersion: 1, timestampIso: T0, reason: "Skip approval" })
    ).toThrow(/not permitted/);

    // Stale evidence protection
    const stale = processEvidenceUpdate({
      currentCase: state,
      graph,
      inventory,
      timestampIso: T2,
      priorObservedAtIso: T2,
      priorVersion: 2,
      update: {
        idempotencyKey: "evt-stale-v1",
        elapsedHours: 2,
        evidence: {
          id: "EV-OLD",
          caseId: state.caseId,
          supplierId: "SUP-B",
          componentId: "ECU-BRK-884",
          field: "deliveryHours",
          value: 48,
          unit: "hours",
          status: "VERIFIED",
          sourceDocumentId: "OLD-DOC",
          sourceExcerpt: "2 days",
          observedAtIso: T0,
          version: 1,
          contentHash: "hash-old",
          isSyntheticAssumption: false,
        },
      },
    });
    expect(stale.status).toBe("STALE_IGNORED");
    expect(stale.nextCase.state).toBe("APPROVED");
  });
});
