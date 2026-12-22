import { computeInventoryRunway } from "../domain/inventory.js";
import { evaluateAllSuppliers } from "../domain/eligibility.js";
import { calculateFinancialImpact } from "../domain/financial.js";
import { evaluateValueOfInformation } from "../domain/voi.js";
import { calculateDecisionDeadline } from "../domain/deadline.js";
import { generateTargetedEvidenceRequest } from "../domain/evidence-request.js";
import { buildCaseDependencyGraph } from "../domain/dependency-graph.js";
import {
  recordHumanApproval,
  transitionCase,
  type RecoveryCaseState,
} from "../domain/state-machine.js";
import { processIncomingSupplierEmail } from "../domain/pipeline.js";
import { formatMoney } from "../domain/money.js";
import type {
  Actor,
  EvidenceRecord,
  EvidenceRequestCandidate,
  InventoryParams,
  SupplierProfile,
} from "../domain/types.js";

/**
 * Executable local CLI demonstration using the real ProofShift domain engine
 * AND real raw-email extraction/validation/invalidation pipeline.
 * All data is clearly labelled SYNTHETIC for demonstration; zero hardcoded outputs.
 */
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
  name: "South India Auto Systems",
  currency: "INR",
  unitPrice: 500,
  deliveryHours: 72,
  confirmedCapacityUnits: 5000,
  qualityCertStatus: "MISSING",
  priceStatus: "CONFIRMED",
  evidenceStatus: "UNVERIFIED",
  missingEvidenceFields: ["qualityCert"],
  evidenceIds: ["EV-A-PRICE"],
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
  evidenceIds: ["EV-B-DEL", "EV-B-PRICE", "EV-B-CAP", "EV-B-CERT"],
};

const supC: SupplierProfile = {
  id: "SUP-C",
  name: "Chennai Rapid Components",
  currency: "INR",
  unitPrice: 450,
  deliveryHours: 48,
  confirmedCapacityUnits: null,
  qualityCertStatus: "VERIFIED",
  priceStatus: "CONFIRMED",
  evidenceStatus: "UNVERIFIED",
  missingEvidenceFields: ["capacityUnits"],
  evidenceIds: ["EV-C-PRICE", "EV-C-CERT"],
};

const candidates: EvidenceRequestCandidate[] = [
  {
    requestId: "REQ-C-CAP",
    supplierId: "SUP-C",
    missingField: "capacityUnits",
    responseHours: 4,
    evidenceAcquisitionCost: 10000,
    isSyntheticAssumption: true,
    outcomes: [
      {
        label: "Confirmed 5000 units",
        probability: "0.7",
        updatedSupplier: {
          ...supC,
          confirmedCapacityUnits: 5000,
          evidenceStatus: "VERIFIED",
          missingEvidenceFields: [],
        },
      },
      { label: "Unavailable", probability: "0.3", isInconclusive: true },
    ],
  },
  {
    requestId: "REQ-A-CERT",
    supplierId: "SUP-A",
    missingField: "qualityCert",
    responseHours: 6,
    evidenceAcquisitionCost: 15000,
    isSyntheticAssumption: true,
    outcomes: [
      {
        label: "Valid cert provided",
        probability: "0.5",
        updatedSupplier: {
          ...supA,
          qualityCertStatus: "VERIFIED",
          evidenceStatus: "VERIFIED",
          missingEvidenceFields: [],
        },
      },
      { label: "Cert missing/expired", probability: "0.5", isInconclusive: true },
    ],
  },
];

const manager: Actor = {
  id: "MGR-SIM-01",
  name: "Simulated Plant Procurement Manager",
  role: "PROCUREMENT_MANAGER",
  authenticated: true,
};

const system: Actor = {
  id: "SYSTEM",
  name: "ProofShift Engine",
  role: "SYSTEM",
  authenticated: true,
};

console.log("=== ProofShift Core Engine CLI Demo (SYNTHETIC DATA) ===\n");

// 1. Inventory & stockout
const runway = computeInventoryRunway(inventory);
console.log(
  `1. Inventory & Stockout: ${String(inventory.availableInventoryUnits)} units @ ${runway.hourlyConsumption.toFixed(2)}/hr -> ${runway.coverageHours.toString()}h runway (stockout: ${runway.stockoutTimestampIso})`
);

// 2. Supplier eligibility
const elig = evaluateAllSuppliers([supA, supB, supC], inventory.requiredQuantityUnits, inventory.currency);
console.log("2. Supplier Eligibility:");
for (const r of elig.results) {
  console.log(`   - ${r.supplierId}: ${r.status}${r.conditionalReasons.length ? ` (${r.conditionalReasons[0]})` : ""}`);
}

// 3. Decision deadline
const deadline = calculateDecisionDeadline({
  inventory,
  fallbackSupplier: supB,
  currentTimestampIso: T0,
});
console.log(
  `3. Decision Deadline: ${deadline.totalDecisionWindowHours?.toString()}h safe window (cutoff: ${deadline.latestSafeDecisionTimestampIso})`
);

// 4. VoI Ranking
const voi = evaluateValueOfInformation({
  inventory,
  suppliers: [supA, supB, supC],
  candidates,
  elapsedHours: 0,
  remainingDecisionHours: deadline.remainingDecisionHours,
});
console.log("4. Evidence VoI Ranking:");
for (const r of voi.rankedRequests) {
  console.log(
    `   #${r.rank} ${r.supplierId}.${r.missingField}: Net VoI = INR ${formatMoney(r.netVoI)} (ETA ${r.responseHours.toString()}h)`
  );
}

// 5. Targeted Evidence Request Draft
if (voi.topRequest) {
  const draft = generateTargetedEvidenceRequest({
    supplier: supC,
    componentId: inventory.componentId,
    requiredQuantityUnits: 5000,
    rankedRequest: voi.topRequest,
    deadline,
    currency: "INR",
  });
  console.log(`5. Draft Evidence Request [${draft.status}]: "${draft.specificQuestion}"`);
}

// 6. Approve Supplier B (simulated human approval with full policy + evidence verification)
const baselineImpact = calculateFinancialImpact({
  inventory,
  supplier: supB,
  elapsedHours: 0,
  includeApprovalDelay: true,
});
let state: RecoveryCaseState = {
  caseId: "CASE-ECU-884",
  state: "DRAFT",
  version: 0,
  policyVersion: "1.0.0",
  approvalSnapshots: [],
  auditLog: [],
  processedIdempotencyKeys: [],
};
state = transitionCase({ current: state, toState: "INVESTIGATING", actor: system, expectedVersion: state.version, timestampIso: T0, reason: "Incident intake" });
state = transitionCase({ current: state, toState: "AWAITING_APPROVAL", actor: system, expectedVersion: state.version, timestampIso: T0, reason: "Verified fallback ready" });
const initialEvidence: EvidenceRecord[] = [
  {
    id: "EV-B-DEL",
    caseId: "CASE-ECU-884",
    supplierId: "SUP-B",
    componentId: inventory.componentId,
    field: "deliveryHours",
    value: 96,
    unit: "hours",
    status: "VERIFIED",
    sourceDocumentId: "QUOTE-B-01",
    sourceExcerpt: "committed delivery lead time of 4 days",
    observedAtIso: T0,
    version: 1,
    contentHash: "hash-b-96",
    isSyntheticAssumption: true,
  },
  {
    id: "EV-B-PRICE",
    caseId: "CASE-ECU-884",
    supplierId: "SUP-B",
    componentId: inventory.componentId,
    field: "unitPrice",
    value: 650,
    unit: "INR/unit",
    status: "VERIFIED",
    sourceDocumentId: "QUOTE-B-01",
    sourceExcerpt: "₹650 per unit",
    observedAtIso: T0,
    version: 1,
    contentHash: "hash-b-650",
    isSyntheticAssumption: true,
  },
];

state = recordHumanApproval({
  current: state,
  actor: manager,
  expectedVersion: state.version,
  timestampIso: T0,
  reason: "Approve verified fallback SUP-B (simulated demo manager)",
  supplier: supB,
  inventory,
  currentEvidenceVersions: { "EV-B-DEL": 1, "EV-B-PRICE": 1 },
  trustedEvidenceRecords: initialEvidence,
  snapshot: {
    approvedSupplierId: "SUP-B",
    referencedEvidence: [
      { id: "EV-B-DEL", supplierId: "SUP-B", field: "deliveryHours", value: 96, version: 1, status: "VERIFIED" },
      { id: "EV-B-PRICE", supplierId: "SUP-B", field: "unitPrice", value: 650, version: 1, status: "VERIFIED" },
    ],
    financialSnapshot: {
      currency: "INR",
      procurementCost: formatMoney(baselineImpact.procurementCost),
      expeditingCost: formatMoney(baselineImpact.expeditingCost),
      operationalLoss: formatMoney(baselineImpact.downtimeCost),
      totalActualLoss: formatMoney(baselineImpact.totalActualLoss),
      revenueExposure: formatMoney(baselineImpact.revenueExposure),
      arrivalHours: baselineImpact.arrivalHours.toString(),
      downtimeHours: baselineImpact.downtimeHours.toString(),
      shortageUnits: baselineImpact.shortageUnits,
    },
  },
});
console.log(`6. Approval Recorded: ${state.state} (snapshot ${state.approvalSnapshots[0]?.snapshotId})`);

// 7. Build complete dynamic Evidence Dependency Graph from actual supplier facts & evidence
const graph = buildCaseDependencyGraph({
  caseId: state.caseId,
  componentId: inventory.componentId,
  suppliers: [supA, supB, supC],
  evidenceRecords: initialEvidence,
  recommendedSupplierId: "SUP-B",
  approvedSupplierId: "SUP-B",
  approvalSnapshotId: state.approvalSnapshots[0]?.snapshotId,
});

// 8. Real raw email intake -> extraction -> grounding -> contradiction -> human verification -> invalidation
const rawDisruptionEmail = `Subject: Urgent delivery revision – ECU-BRK-884
From: Bharat Precision Systems
Due to severe congestion at Ennore Port, our previously committed delivery lead time of 4 days for ECU-BRK-884 has been revised to 7 days.
We confirm the allocation of 5,000 units for your order.
The agreed unit price remains ₹650 per unit.`;

const pipelineResult = processIncomingSupplierEmail({
  sourceId: "EMAIL-001",
  rawEmail: rawDisruptionEmail,
  supplierRegistry: {
    "SUP-A": supA.name,
    "SUP-B": supB.name,
    "SUP-C": supC.name,
  },
  currentCase: state,
  graph,
  inventory,
  suppliers: [supA, supB, supC],
  elapsedHours: 2,
  timestampIso: T2,
  idempotencyKey: "evt-email-001",
  priorVersion: 1,
  priorObservedAtIso: T0,
  simulatedHumanVerified: true, // Explicit simulated human verification (AI never auto-verifies!)
});

console.log(`7. Raw Email Pipeline: groundingValid=${pipelineResult.groundingValid}, contradiction=${pipelineResult.contradictionDetected}, status=${pipelineResult.revalidation?.status ?? "HOLD"}`);
console.log(`8. Broken Dependencies (${pipelineResult.revalidation?.brokenNodeIds.length ?? 0} nodes): ${(pipelineResult.revalidation?.brokenNodeIds ?? []).join(" -> ")}`);
const imp = pipelineResult.revalidation?.recalculatedImpact;
if (imp) {
  console.log(
    `9. Updated Impact: arrival=${imp.arrivalHours.toString()}h, downtime=${imp.downtimeHours.toString()}h, shortage=${imp.shortageUnits} units, downtimeCost=INR ${formatMoney(imp.downtimeCost)}, totalActualLoss=INR ${formatMoney(imp.totalActualLoss)}, separateRevenueExposure=INR ${formatMoney(imp.revenueExposure)}`
  );
}
console.log(`10. New State: ${pipelineResult.revalidation?.nextCase.state ?? state.state} (fresh human approval required)`);
console.log(`11. Recovery Recommendation: ${pipelineResult.recommendedRecoverySupplierId ?? "ESCALATE"}`);
console.log(`12. Audit Events (${pipelineResult.revalidation?.nextCase.auditLog.length ?? 0}): ${(pipelineResult.revalidation?.nextCase.auditLog ?? []).map((e) => e.action).join(" -> ")}`);
