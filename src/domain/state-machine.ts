import {
  DomainError,
  type Actor,
  type ApprovalSnapshot,
  type AuditEvent,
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
}): RecoveryCaseState {
  const { current, toState, actor } = params;

  // Idempotent duplicate check first
  if (
    params.idempotencyKey !== undefined &&
    current.processedIdempotencyKeys.includes(params.idempotencyKey)
  ) {
    return current;
  }

  // Optimistic locking check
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
 * Records an immutable human approval snapshot anchored to referenced evidence versions.
 */
export function recordHumanApproval(params: {
  current: RecoveryCaseState;
  actor: Actor;
  expectedVersion: number;
  timestampIso: string;
  snapshot: Omit<ApprovalSnapshot, "snapshotId" | "caseId" | "approverId" | "approverRole" | "approvedAtIso" | "policyVersion" | "caseVersion" | "status">;
  reason: string;
  idempotencyKey?: string;
}): RecoveryCaseState {
  if (
    params.idempotencyKey !== undefined &&
    params.current.processedIdempotencyKeys.includes(params.idempotencyKey)
  ) {
    return params.current;
  }

  assertHumanAuthorized(params.actor, "APPROVED");

  const transitioned = transitionCase({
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
    status: "ACTIVE",
  });

  return {
    ...transitioned,
    approvalSnapshots: [...transitioned.approvalSnapshots, immutableSnapshot],
  };
}
