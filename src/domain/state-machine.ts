import { evaluateSupplierEligibility } from "./eligibility.js";
import { calculateFinancialImpact } from "./financial.js";
import { formatMoney, type Decimal } from "./money.js";
import {
  DomainError,
  type Actor,
  type ApprovalSnapshot,
  type AuditEvent,
  type CurrencyCode,
  type EvidenceRecord,
  type InventoryParams,
  type SupplierProfile,
  type WorkflowState,
} from "./types.js";

export const VALID_TRANSITIONS: Readonly<Record<WorkflowState, readonly WorkflowState[]>> = {
  DRAFT: ["INVESTIGATING"],
  INVESTIGATING: ["EVIDENCE_PENDING", "RECOMMENDATION_READY", "AWAITING_APPROVAL", "ESCALATED"],
  EVIDENCE_PENDING: ["INVESTIGATING", "RECOMMENDATION_READY", "AWAITING_APPROVAL", "ESCALATED"],
  RECOMMENDATION_READY: ["AWAITING_APPROVAL", "EVIDENCE_PENDING", "ESCALATED"],
  AWAITING_APPROVAL: ["APPROVED", "REJECTED", "EVIDENCE_PENDING", "ESCALATED"],
  APPROVED: ["EXECUTED", "INVALIDATED_REOPENED", "ESCALATED"],
  INVALIDATED_REOPENED: ["INVESTIGATING", "RECOMMENDATION_READY", "AWAITING_APPROVAL", "ESCALATED"],
  REJECTED: ["INVESTIGATING"],
  EXECUTED: ["ESCALATED"],
  ESCALATED: ["AWAITING_APPROVAL", "REJECTED", "EXECUTED"],
};

const HUMAN_APPROVAL_ROLES: ReadonlySet<Actor["role"]> = new Set([
  "PROCUREMENT_MANAGER",
  "QUALITY_LEAD",
]);

const HUMAN_ONLY_TARGETS: ReadonlySet<WorkflowState> = new Set([
  "APPROVED",
  "REJECTED",
  "EXECUTED",
]);

export function canTransition(from: WorkflowState, to: WorkflowState): boolean {
  return VALID_TRANSITIONS[from].includes(to);
}

export function assertHumanAuthorized(actor: Actor, targetState: WorkflowState): void {
  if (!actor.authenticated) {
    throw new DomainError(
      "UNAUTHENTICATED_ACTOR",
      `Actor "${actor.id}" is not authenticated and cannot perform "${targetState}".`
    );
  }
  if (actor.role === "AI" || actor.role === "SYSTEM") {
    throw new DomainError(
      "UNAUTHORIZED_ROLE",
      `Actor role "${actor.role}" is forbidden from transitioning workflow to "${targetState}".`
    );
  }
  if (!HUMAN_APPROVAL_ROLES.has(actor.role)) {
    throw new DomainError(
      "INSUFFICIENT_ROLE",
      `Actor role "${actor.role}" lacks approval authority for "${targetState}".`
    );
  }
}

export interface RecoveryCaseState {
  readonly caseId: string;
  readonly state: WorkflowState;
  readonly version: number;
  readonly policyVersion: string;
  readonly approvalSnapshots: readonly ApprovalSnapshot[];
  readonly auditLog: readonly AuditEvent[];
  readonly processedIdempotencyKeys: readonly string[];
}

function assertAuthoritativeEvidence(params: {
  referencedEvidence: ApprovalSnapshot["referencedEvidence"];
  approvedSupplierId: string;
  caseId: string;
  componentId?: string | undefined;
  timestampIso: string;
  currentEvidenceVersions: Readonly<Record<string, number>>;
  trustedEvidenceRecords?: readonly EvidenceRecord[] | undefined;
  requireTrustedRecords: boolean;
}): void {
  if (params.referencedEvidence.length === 0) {
    throw new DomainError(
      "EMPTY_APPROVAL_EVIDENCE",
      "Approval requires at least one verified evidence dependency."
    );
  }
  if (params.requireTrustedRecords && (!params.trustedEvidenceRecords || params.trustedEvidenceRecords.length === 0)) {
    throw new DomainError(
      "MISSING_TRUSTED_EVIDENCE",
      "Authoritative trustedEvidenceRecords from server repository are mandatory."
    );
  }

  if (params.trustedEvidenceRecords) {
    const scoped = params.trustedEvidenceRecords.filter(
      (t) =>
        t.caseId === params.caseId &&
        t.supplierId === params.approvedSupplierId &&
        (params.componentId === undefined || t.componentId === params.componentId)
    );

    // Resolve latest non-rejected evidence per field by (version, observedAtIso)
    const latestByField = new Map<string, EvidenceRecord>();
    for (const rec of scoped) {
      if (rec.rejectedReason !== undefined) continue;
      const existing = latestByField.get(rec.field);
      if (
        !existing ||
        rec.version > existing.version ||
        (rec.version === existing.version &&
          Date.parse(rec.observedAtIso) > Date.parse(existing.observedAtIso))
      ) {
        latestByField.set(rec.field, rec);
      }
    }

    for (const [field, latest] of latestByField.entries()) {
      if (latest.status === "CONFLICT" || latest.status === "UNVERIFIED") {
        throw new DomainError(
          "REVIEW_HOLD_CONTRADICTION",
          `REVIEW_HOLD: Latest evidence "${latest.id}" for ${params.approvedSupplierId}.${field} (v${latest.version}) has unresolved status "${latest.status}".`
        );
      }
    }
  }

  const nowMs = Date.parse(params.timestampIso);
  for (const ev of params.referencedEvidence) {
    if (ev.supplierId !== params.approvedSupplierId) {
      throw new DomainError(
        "CROSS_SUPPLIER_EVIDENCE",
        `Evidence "${ev.id}" belongs to supplier "${ev.supplierId}", not approved supplier "${params.approvedSupplierId}".`
      );
    }
    if (ev.status !== "VERIFIED") {
      throw new DomainError(
        "UNVERIFIED_APPROVAL_EVIDENCE",
        `Cannot proceed with non-VERIFIED evidence "${ev.id}" (status: ${ev.status}).`
      );
    }
    if (!(ev.id in params.currentEvidenceVersions)) {
      throw new DomainError(
        "MISSING_AUTHORITATIVE_VERSION",
        `Missing authoritative evidence version for "${ev.id}".`
      );
    }
    const currentVer = params.currentEvidenceVersions[ev.id];
    if (ev.version !== currentVer) {
      throw new DomainError(
        "STALE_EVIDENCE_VERSION",
        `Evidence "${ev.id}" version ${ev.version} does not match current version ${currentVer}.`
      );
    }
    if (params.trustedEvidenceRecords) {
      const trusted = params.trustedEvidenceRecords.find((t) => t.id === ev.id);
      if (
        !trusted ||
        trusted.caseId !== params.caseId ||
        (params.componentId !== undefined && trusted.componentId !== params.componentId) ||
        trusted.supplierId !== params.approvedSupplierId ||
        trusted.field !== ev.field ||
        trusted.version !== ev.version ||
        trusted.status !== "VERIFIED" ||
        !trusted.sourceDocumentId ||
        String(trusted.value) !== String(ev.value)
      ) {
        throw new DomainError(
          "UNTRUSTED_EVIDENCE_RECORD",
          `Referenced evidence "${ev.id}" does not match authoritative repository records.`
        );
      }
      const newerForField = params.trustedEvidenceRecords.find(
        (t) =>
          t.caseId === params.caseId &&
          (params.componentId === undefined || t.componentId === params.componentId) &&
          t.supplierId === params.approvedSupplierId &&
          t.field === ev.field &&
          t.rejectedReason === undefined &&
          t.version > ev.version
      );
      if (newerForField) {
        if (newerForField.status === "CONFLICT" || newerForField.status === "UNVERIFIED") {
          throw new DomainError(
            "REVIEW_HOLD_CONTRADICTION",
            `REVIEW_HOLD: Newer ${newerForField.status} evidence "${newerForField.id}" (v${newerForField.version}) supersedes "${ev.id}" (v${ev.version}).`
          );
        }
        throw new DomainError(
          "STALE_EVIDENCE_VERSION",
          `Evidence "${ev.id}" (v${ev.version}) is superseded by "${newerForField.id}" (v${newerForField.version}).`
        );
      }
      if (trusted.expiresAtIso !== undefined && !Number.isNaN(nowMs)) {
        const expMs = Date.parse(trusted.expiresAtIso);
        if (!Number.isNaN(expMs) && expMs <= nowMs) {
          throw new DomainError(
            "EXPIRED_EVIDENCE",
            `Evidence "${ev.id}" expired at ${trusted.expiresAtIso}.`
          );
        }
      }
    }
  }
}

function revalidateActiveSnapshotForExecution(params: {
  current: RecoveryCaseState;
  timestampIso: string;
  currentEvidenceVersions?: Readonly<Record<string, number>> | undefined;
  trustedEvidenceRecords?: readonly EvidenceRecord[] | undefined;
  supplier?: SupplierProfile | undefined;
  inventory?: InventoryParams | undefined;
}): void {
  const activeSnap = params.current.approvalSnapshots.find((s) => s.status === "ACTIVE");
  if (!activeSnap) {
    throw new DomainError(
      "MISSING_ACTIVE_APPROVAL_SNAPSHOT",
      "Cannot transition to EXECUTED without an ACTIVE immutable approval snapshot."
    );
  }
  if (!Object.isFrozen(activeSnap)) {
    throw new DomainError(
      "MUTABLE_APPROVAL_SNAPSHOT",
      "Approval snapshot must be immutable before execution."
    );
  }
  if (activeSnap.policyVersion !== params.current.policyVersion) {
    throw new DomainError(
      "POLICY_VERSION_MISMATCH",
      `Approval snapshot policy "${activeSnap.policyVersion}" does not match current policy "${params.current.policyVersion}".`
    );
  }
  if (!params.currentEvidenceVersions) {
    throw new DomainError(
      "MISSING_AUTHORITATIVE_VERSION",
      "Mandatory currentEvidenceVersions must be provided to revalidate execution."
    );
  }

  assertAuthoritativeEvidence({
    referencedEvidence: activeSnap.referencedEvidence,
    approvedSupplierId: activeSnap.approvedSupplierId,
    caseId: params.current.caseId,
    componentId: params.inventory?.componentId,
    timestampIso: params.timestampIso,
    currentEvidenceVersions: params.currentEvidenceVersions,
    trustedEvidenceRecords: params.trustedEvidenceRecords,
    requireTrustedRecords: false,
  });

  if (params.supplier && params.inventory) {
    const elig = evaluateSupplierEligibility(
      params.supplier,
      params.inventory.requiredQuantityUnits,
      params.inventory.currency
    );
    if (elig.status !== "ELIGIBLE") {
      throw new DomainError(
        "INELIGIBLE_SUPPLIER_EXECUTION",
        `Cannot execute supplier "${params.supplier.id}" with status "${elig.status}".`
      );
    }
  }
}

function applyTransition(params: {
  current: RecoveryCaseState;
  toState: WorkflowState;
  actor: Actor;
  expectedVersion: number;
  timestampIso: string;
  reason: string;
  evidenceIds?: readonly string[];
  financialImpact?: string;
  idempotencyKey?: string;
  action?: string;
  currentEvidenceVersions?: Readonly<Record<string, number>>;
  trustedEvidenceRecords?: readonly EvidenceRecord[];
  supplier?: SupplierProfile;
  inventory?: InventoryParams;
}): RecoveryCaseState {
  const { current, toState, actor } = params;

  if (
    params.idempotencyKey !== undefined &&
    current.processedIdempotencyKeys.includes(params.idempotencyKey)
  ) {
    return current;
  }

  if (params.expectedVersion !== current.version) {
    throw new DomainError(
      "VERSION_CONFLICT",
      `Stale version: expected ${params.expectedVersion}, current is ${current.version}.`
    );
  }

  if (!canTransition(current.state, toState)) {
    throw new DomainError(
      "INVALID_TRANSITION",
      `Transition "${current.state}" -> "${toState}" is not permitted.`
    );
  }

  if (HUMAN_ONLY_TARGETS.has(toState)) {
    assertHumanAuthorized(actor, toState);
  }

  if (toState === "EXECUTED") {
    revalidateActiveSnapshotForExecution({
      current,
      timestampIso: params.timestampIso,
      currentEvidenceVersions: params.currentEvidenceVersions,
      trustedEvidenceRecords: params.trustedEvidenceRecords,
      supplier: params.supplier,
      inventory: params.inventory,
    });
  }

  const nextVersion = current.version + 1;
  const event: AuditEvent = {
    eventId: `EVT-${current.caseId}-V${nextVersion}`,
    caseId: current.caseId,
    timestampIso: params.timestampIso,
    actorId: actor.id,
    actorRole: actor.role,
    action: params.action ?? `TRANSITION_${toState}`,
    fromState: current.state,
    toState,
    version: nextVersion,
    evidenceIds: [...(params.evidenceIds ?? [])],
    reason: params.reason,
    ...(params.financialImpact !== undefined ? { financialImpact: params.financialImpact } : {}),
    ...(params.idempotencyKey !== undefined ? { idempotencyKey: params.idempotencyKey } : {}),
  };

  return {
    ...current,
    state: toState,
    version: nextVersion,
    auditLog: [...current.auditLog, Object.freeze(event)],
    processedIdempotencyKeys: params.idempotencyKey
      ? [...current.processedIdempotencyKeys, params.idempotencyKey]
      : current.processedIdempotencyKeys,
  };
}

/**
 * Generic transition API. Direct transitions to APPROVED are BLOCKED.
 */
export function transitionCase(params: {
  current: RecoveryCaseState;
  toState: WorkflowState;
  actor: Actor;
  expectedVersion: number;
  timestampIso: string;
  reason: string;
  evidenceIds?: readonly string[];
  financialImpact?: string;
  idempotencyKey?: string;
  action?: string;
  currentEvidenceVersions?: Readonly<Record<string, number>>;
  trustedEvidenceRecords?: readonly EvidenceRecord[];
  supplier?: SupplierProfile;
  inventory?: InventoryParams;
}): RecoveryCaseState {
  if (
    params.idempotencyKey !== undefined &&
    params.current.processedIdempotencyKeys.includes(params.idempotencyKey)
  ) {
    return params.current;
  }

  if (params.toState === "APPROVED") {
    throw new DomainError(
      "APPROVAL_BYPASS_BLOCKED",
      "Direct transition to APPROVED via transitionCase() is forbidden. Use recordHumanApproval() with verified evidence and eligible supplier."
    );
  }

  return applyTransition(params);
}

/**
 * Records an immutable human approval snapshot with mandatory supplier,
 * inventory, authoritative evidence versions, trusted repository records,
 * and full 9-field financial snapshot verification.
 */
export function recordHumanApproval(params: {
  current: RecoveryCaseState;
  actor: Actor;
  expectedVersion: number;
  timestampIso: string;
  snapshot: Omit<
    ApprovalSnapshot,
    | "snapshotId"
    | "caseId"
    | "approverId"
    | "approverRole"
    | "approvedAtIso"
    | "policyVersion"
    | "caseVersion"
    | "status"
  >;
  reason: string;
  idempotencyKey?: string;
  supplier: SupplierProfile;
  inventory: InventoryParams;
  currentEvidenceVersions: Readonly<Record<string, number>>;
  trustedEvidenceRecords: readonly EvidenceRecord[];
  elapsedHours?: Decimal.Value;
  expectedCurrency?: CurrencyCode;
}): RecoveryCaseState {
  if (
    params.idempotencyKey !== undefined &&
    params.current.processedIdempotencyKeys.includes(params.idempotencyKey)
  ) {
    return params.current;
  }

  assertHumanAuthorized(params.actor, "APPROVED");

  if (params.supplier.id !== params.snapshot.approvedSupplierId) {
    throw new DomainError(
      "SUPPLIER_ID_MISMATCH",
      `Snapshot approvedSupplierId "${params.snapshot.approvedSupplierId}" does not match supplier "${params.supplier.id}".`
    );
  }

  const elig = evaluateSupplierEligibility(
    params.supplier,
    params.inventory.requiredQuantityUnits,
    params.expectedCurrency ?? params.inventory.currency
  );
  if (elig.status !== "ELIGIBLE") {
    throw new DomainError(
      "INELIGIBLE_SUPPLIER_APPROVAL",
      `Cannot approve supplier "${params.supplier.id}" with eligibility status "${elig.status}".`
    );
  }

  assertAuthoritativeEvidence({
    referencedEvidence: params.snapshot.referencedEvidence,
    approvedSupplierId: params.snapshot.approvedSupplierId,
    caseId: params.current.caseId,
    componentId: params.inventory.componentId,
    timestampIso: params.timestampIso,
    currentEvidenceVersions: params.currentEvidenceVersions,
    trustedEvidenceRecords: params.trustedEvidenceRecords,
    requireTrustedRecords: true,
  });

  // Verify ALL 9 financial snapshot fields against deterministic calculation
  const expectedImpact = calculateFinancialImpact({
    inventory: params.inventory,
    supplier: params.supplier,
    elapsedHours: params.elapsedHours ?? 0,
    includeApprovalDelay: true,
  });
  const fin = params.snapshot.financialSnapshot;
  if (
    fin.currency !== expectedImpact.currency ||
    fin.procurementCost !== formatMoney(expectedImpact.procurementCost) ||
    fin.expeditingCost !== formatMoney(expectedImpact.expeditingCost) ||
    fin.operationalLoss !== formatMoney(expectedImpact.downtimeCost) ||
    fin.totalActualLoss !== formatMoney(expectedImpact.totalActualLoss) ||
    fin.revenueExposure !== formatMoney(expectedImpact.revenueExposure) ||
    fin.arrivalHours !== expectedImpact.arrivalHours.toString() ||
    fin.downtimeHours !== expectedImpact.downtimeHours.toString() ||
    fin.shortageUnits !== expectedImpact.shortageUnits
  ) {
    throw new DomainError(
      "INCONSISTENT_FINANCIAL_SNAPSHOT",
      `Financial snapshot does not match deterministic calculation (expected ${expectedImpact.currency} ${formatMoney(expectedImpact.totalActualLoss)}, got ${fin.currency} ${fin.totalActualLoss}).`
    );
  }

  const transitioned = applyTransition({
    current: params.current,
    toState: "APPROVED",
    actor: params.actor,
    expectedVersion: params.expectedVersion,
    timestampIso: params.timestampIso,
    reason: params.reason,
    evidenceIds: params.snapshot.referencedEvidence.map((e) => e.id),
    financialImpact: params.snapshot.financialSnapshot.totalActualLoss,
    ...(params.idempotencyKey !== undefined ? { idempotencyKey: params.idempotencyKey } : {}),
    action: "HUMAN_APPROVAL_GRANTED",
  });

  const immutableSnapshot: ApprovalSnapshot = Object.freeze({
    snapshotId: `SNAP-${transitioned.caseId}-V${transitioned.version}`,
    caseId: transitioned.caseId,
    approvedSupplierId: params.snapshot.approvedSupplierId,
    approverId: params.actor.id,
    approverRole: params.actor.role,
    approvedAtIso: params.timestampIso,
    policyVersion: transitioned.policyVersion,
    caseVersion: transitioned.version,
    referencedEvidence: Object.freeze(
      params.snapshot.referencedEvidence.map((e) => Object.freeze({ ...e }))
    ),
    financialSnapshot: Object.freeze({ ...params.snapshot.financialSnapshot }),
    ...(params.snapshot.approvedStrategy !== undefined
      ? { approvedStrategy: params.snapshot.approvedStrategy }
      : {}),
    ...(params.snapshot.approvedExpediteUnits !== undefined
      ? { approvedExpediteUnits: params.snapshot.approvedExpediteUnits }
      : {}),
    status: "ACTIVE",
  });

  return {
    ...transitioned,
    approvalSnapshots: [...transitioned.approvalSnapshots, immutableSnapshot],
  };
}
