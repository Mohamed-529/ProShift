import { EvidenceDependencyGraph } from "./dependency-graph.js";
import { calculateFinancialImpact, type FinancialImpactBreakdown } from "./financial.js";
import { Decimal, formatMoney } from "./money.js";
import {
  transitionCase,
  type RecoveryCaseState,
} from "./state-machine.js";
import type {
  Actor,
  ApprovalSnapshot,
  EvidenceRecord,
  InventoryParams,
  SupplierProfile,
} from "./types.js";

export interface IncomingEvidenceUpdate {
  readonly idempotencyKey: string;
  readonly evidence: EvidenceRecord;
  readonly elapsedHours: Decimal.Value;
  readonly updatedSupplier?: SupplierProfile | undefined;
}

export interface RevalidationOutcome {
  readonly nextCase: RecoveryCaseState;
  readonly status:
    | "DUPLICATE_IGNORED"
    | "STALE_IGNORED"
    | "UNRELATED_NO_CHANGE"
    | "NON_MATERIAL_NO_CHANGE"
    | "INVALIDATED_REOPENED"
    | "EXECUTED_ESCALATED";
  readonly brokenNodeIds: readonly string[];
  readonly affectedApprovalId: string | null;
  readonly recalculatedImpact: FinancialImpactBreakdown | null;
  readonly reason: string;
}

const SYSTEM_ACTOR: Actor = {
  id: "SYSTEM-REVALIDATOR",
  name: "ProofShift Revalidation Engine",
  role: "SYSTEM",
  authenticated: true,
};

const MATERIAL_FIELDS = new Set([
  "deliveryHours",
  "unitPrice",
  "capacityUnits",
  "qualityCert",
]);

/**
 * Automatic Approval Invalidation & Revalidation Engine.
 * - Duplicate event -> idempotent no-op.
 * - Stale timestamp/version -> rejected, preserves newer evidence.
 * - Unrelated / non-material update -> preserves valid approval.
 * - Material update affecting unexecuted APPROVED -> INVALIDATED_REOPENED + recalculation.
 * - Material update affecting EXECUTED -> ESCALATED (history preserved, never silently reverted).
 */
export function processEvidenceUpdate(params: {
  currentCase: RecoveryCaseState;
  graph: EvidenceDependencyGraph;
  inventory: InventoryParams;
  update: IncomingEvidenceUpdate;
  timestampIso: string;
  priorObservedAtIso?: string | undefined;
  priorVersion?: number | undefined;
}): RevalidationOutcome {
  const { currentCase, graph, inventory, update, timestampIso } = params;

  // 1. Idempotency guard
  if (currentCase.processedIdempotencyKeys.includes(update.idempotencyKey)) {
    return {
      nextCase: currentCase,
      status: "DUPLICATE_IGNORED",
      brokenNodeIds: [],
      affectedApprovalId: null,
      recalculatedImpact: null,
      reason: `Duplicate event "${update.idempotencyKey}" ignored idempotently.`,
    };
  }

  // 2. Stale evidence protection
  if (
    params.priorVersion !== undefined &&
    update.evidence.version < params.priorVersion
  ) {
    return {
      nextCase: currentCase,
      status: "STALE_IGNORED",
      brokenNodeIds: [],
      affectedApprovalId: null,
      recalculatedImpact: null,
      reason: `Stale evidence version (${update.evidence.version} < ${params.priorVersion}) ignored.`,
    };
  }
  if (
    params.priorObservedAtIso !== undefined &&
    Date.parse(update.evidence.observedAtIso) < Date.parse(params.priorObservedAtIso)
  ) {
    return {
      nextCase: currentCase,
      status: "STALE_IGNORED",
      brokenNodeIds: [],
      affectedApprovalId: null,
      recalculatedImpact: null,
      reason: "Outdated evidence timestamp cannot overwrite newer evidence.",
    };
  }

  // 3. Strict case & component isolation check BEFORE touching graph or financials
  if (
    update.evidence.caseId !== currentCase.caseId ||
    update.evidence.componentId !== inventory.componentId
  ) {
    return {
      nextCase: {
        ...currentCase,
        processedIdempotencyKeys: [
          ...currentCase.processedIdempotencyKeys,
          update.idempotencyKey,
        ],
      },
      status: "UNRELATED_NO_CHANGE",
      brokenNodeIds: [],
      affectedApprovalId: null,
      recalculatedImpact: null,
      reason: `Evidence (${update.evidence.caseId}/${update.evidence.componentId}) does not match active case/component (${currentCase.caseId}/${inventory.componentId}).`,
    };
  }

  // 4. Identify dependent approvals via real Evidence Dependency Graph with mandatory scope
  const { brokenNodeIds, affectedApprovalIds } = graph.findAffectedApprovals(
    update.evidence.supplierId,
    update.evidence.field,
    { caseId: currentCase.caseId, componentId: inventory.componentId }
  );

  if (affectedApprovalIds.length === 0) {
    return {
      nextCase: {
        ...currentCase,
        processedIdempotencyKeys: [
          ...currentCase.processedIdempotencyKeys,
          update.idempotencyKey,
        ],
      },
      status: "UNRELATED_NO_CHANGE",
      brokenNodeIds: [],
      affectedApprovalId: null,
      recalculatedImpact: null,
      reason: `Evidence for ${update.evidence.supplierId}.${update.evidence.field} does not affect any active approval.`,
    };
  }

  // 4. Materiality check against active approval snapshot
  const activeSnapshot = currentCase.approvalSnapshots.find((s) => s.status === "ACTIVE");
  const priorRef = activeSnapshot?.referencedEvidence.find(
    (e) =>
      e.supplierId === update.evidence.supplierId && e.field === update.evidence.field
  );

  const isMaterialField = MATERIAL_FIELDS.has(update.evidence.field);
  const valueChanged =
    priorRef === undefined ||
    String(priorRef.value) !== String(update.evidence.value) ||
    priorRef.status !== update.evidence.status;

  if (!isMaterialField || !valueChanged) {
    return {
      nextCase: {
        ...currentCase,
        processedIdempotencyKeys: [
          ...currentCase.processedIdempotencyKeys,
          update.idempotencyKey,
        ],
      },
      status: "NON_MATERIAL_NO_CHANGE",
      brokenNodeIds: [],
      affectedApprovalId: activeSnapshot?.snapshotId ?? null,
      recalculatedImpact: null,
      reason: "Update is non-material or matches the approved evidence value.",
    };
  }

  // 5. Propagate break through dependency graph
  for (const id of brokenNodeIds) {
    const node = graph.getNode(id);
    if (node && node.supplierId === update.evidence.supplierId && node.field === update.evidence.field) {
      graph.propagateBreak(id, "BROKEN");
    }
  }

  // 6. Recalculate financial & operational impact (includeApprovalDelay = false for already-approved/executed order)
  let recalculatedImpact: FinancialImpactBreakdown | null = null;
  if (update.updatedSupplier) {
    recalculatedImpact = calculateFinancialImpact({
      inventory,
      supplier: update.updatedSupplier,
      elapsedHours: update.elapsedHours,
      includeApprovalDelay: false,
    });
  }

  const impactSummary = recalculatedImpact
    ? `${inventory.currency} ${formatMoney(recalculatedImpact.totalActualLoss)} (downtime ${recalculatedImpact.downtimeHours.toString()}h, exposure ${formatMoney(recalculatedImpact.revenueExposure)} separate)`
    : undefined;

  // 7. Already EXECUTED decisions must ESCALATE (never silently revert!)
  if (currentCase.state === "EXECUTED") {
    const escalated = transitionCase({
      current: currentCase,
      toState: "ESCALATED",
      actor: SYSTEM_ACTOR,
      expectedVersion: currentCase.version,
      timestampIso,
      reason: `Executed agreement affected by revised ${update.evidence.supplierId}.${update.evidence.field} (${String(priorRef?.value)} -> ${String(update.evidence.value)}). Escalated for urgent human contractual review.`,
      evidenceIds: [update.evidence.id],
      ...(impactSummary !== undefined ? { financialImpact: impactSummary } : {}),
      idempotencyKey: update.idempotencyKey,
      action: "EXECUTED_DECISION_ESCALATED",
    });

    const updatedSnapshots: ApprovalSnapshot[] = escalated.approvalSnapshots.map((snap) =>
      snap.status === "ACTIVE"
        ? Object.freeze({
            ...snap,
            status: "ESCALATED" as const,
            invalidatedReason: "Material post-execution evidence change; escalated without reverting.",
            invalidatedAtIso: timestampIso,
          })
        : snap
    );

    return {
      nextCase: { ...escalated, approvalSnapshots: updatedSnapshots },
      status: "EXECUTED_ESCALATED",
      brokenNodeIds,
      affectedApprovalId: activeSnapshot?.snapshotId ?? null,
      recalculatedImpact,
      reason: "Executed decision escalated for human review; original approval history preserved.",
    };
  }

  // 8. Unexecuted APPROVED -> invalidate snapshot & transition to INVALIDATED_REOPENED
  const reopened = transitionCase({
    current: currentCase,
    toState: "INVALIDATED_REOPENED",
    actor: SYSTEM_ACTOR,
    expectedVersion: currentCase.version,
    timestampIso,
    reason: `Material evidence change on ${update.evidence.supplierId}.${update.evidence.field} (${String(priorRef?.value)} -> ${String(update.evidence.value)}). Approval invalidated; fresh human approval required.`,
    evidenceIds: [update.evidence.id],
    ...(impactSummary !== undefined ? { financialImpact: impactSummary } : {}),
    idempotencyKey: update.idempotencyKey,
    action: "APPROVAL_INVALIDATED_REOPENED",
  });

  const updatedSnapshots: ApprovalSnapshot[] = reopened.approvalSnapshots.map((snap) =>
    snap.status === "ACTIVE"
      ? Object.freeze({
          ...snap,
          status: "INVALIDATED" as const,
          invalidatedReason: `Broken dependency: ${update.evidence.supplierId}.${update.evidence.field}`,
          invalidatedAtIso: timestampIso,
        })
      : snap
  );

  return {
    nextCase: { ...reopened, approvalSnapshots: updatedSnapshots },
    status: "INVALIDATED_REOPENED",
    brokenNodeIds,
    affectedApprovalId: activeSnapshot?.snapshotId ?? null,
    recalculatedImpact,
    reason: "Unexecuted approval invalidated and reopened due to material evidence revision.",
  };
}
