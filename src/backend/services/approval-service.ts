import type { Db } from "mongodb";
import { calculateFinancialImpact } from "../../domain/financial.js";
import { diffHoursIso } from "../../domain/inventory.js";
import { formatMoney } from "../../domain/money.js";
import {
  recordHumanApproval,
  transitionCase,
  type RecoveryCaseState,
} from "../../domain/state-machine.js";
import { toDomainActor, type AuthenticatedSession } from "../auth.js";
import { getMongoClient, withTransactionOrAtomic } from "../db.js";
import { MongoRepository } from "../repositories.js";

export async function approveCaseDecision(
  db: Db,
  session: AuthenticatedSession,
  params: {
    caseId: string;
    supplierId: string;
    expectedVersion: number;
    reason: string;
    elapsedHours?: number | undefined;
    timestampIso?: string | undefined;
    approvedStrategy?: "ACCEPT_DELAY" | "EXPEDITE_ALL" | "MINIMUM_SAFE_BRIDGE" | "CUSTOM_QUANTITY" | undefined;
    approvedExpediteUnits?: number | undefined;
    idempotencyKey?: string | undefined;
  }
) {
  const repo = new MongoRepository(db);
  const scope = "case_approve";
  if (params.idempotencyKey) {
    const cached = await repo.checkIdempotency<Record<string, unknown>>(
      session.orgId,
      scope,
      params.idempotencyKey
    );
    if (cached) return cached;
  }

  const client = await getMongoClient();
  const serverNow = new Date().toISOString();

  const { result } = await withTransactionOrAtomic(client, async (txSession) => {
    const c = await repo.getCase(session.orgId, params.caseId, txSession);
    const allowOverride = c.inventory.isSyntheticAssumption || process.env["NODE_ENV"] === "test";
    const now = allowOverride && params.timestampIso ? params.timestampIso : serverNow;
    const elapsed =
      allowOverride && params.elapsedHours !== undefined
        ? Math.max(0, params.elapsedHours)
        : Math.max(0, diffHoursIso(c.inventory.incidentTimestampIso, now).toNumber());

    const supplier = await repo.getSupplier(session.orgId, params.caseId, params.supplierId, txSession);
    const allEv = await repo.listEvidence(session.orgId, params.caseId, txSession);
    const snapshots = await repo.listSnapshots(session.orgId, params.caseId, txSession);
    const audit = await repo.listAuditEvents(session.orgId, params.caseId);

    // Select ONLY the latest non-rejected authoritative evidence per (supplierId, componentId, field)
    const scopedEv = allEv.filter(
      (e) =>
        e.supplierId === params.supplierId &&
        e.componentId === c.inventory.componentId &&
        e.rejectedReason === undefined
    );
    const latestByField = new Map<string, (typeof scopedEv)[number]>();
    for (const ev of scopedEv) {
      const prev = latestByField.get(ev.field);
      if (
        !prev ||
        ev.version > prev.version ||
        (ev.version === prev.version &&
          Date.parse(ev.observedAtIso) > Date.parse(prev.observedAtIso))
      ) {
        latestByField.set(ev.field, ev);
      }
    }
    const supplierVerifiedEv = Array.from(latestByField.values()).filter(
      (e) => e.status === "VERIFIED"
    );
    const currentVersions: Record<string, number> = {};
    for (const ev of allEv) {
      currentVersions[ev.id] = ev.version;
    }

    const impact = calculateFinancialImpact({
      inventory: c.inventory,
      supplier,
      elapsedHours: elapsed,
      includeApprovalDelay: true,
    });

    const domainCase: RecoveryCaseState = {
      caseId: c.caseId,
      state: c.state,
      version: c.version,
      policyVersion: c.policyVersion,
      approvalSnapshots: snapshots.map((s) => Object.freeze({ ...s })),
      auditLog: audit,
      processedIdempotencyKeys: [],
    };

    const next = recordHumanApproval({
      current: domainCase,
      actor: toDomainActor(session),
      expectedVersion: params.expectedVersion,
      timestampIso: now,
      reason: params.reason,
      supplier,
      inventory: c.inventory,
      currentEvidenceVersions: currentVersions,
      trustedEvidenceRecords: allEv,
      elapsedHours: elapsed,
      snapshot: {
        approvedSupplierId: params.supplierId,
        referencedEvidence: supplierVerifiedEv.map((e) => ({
          id: e.id,
          supplierId: e.supplierId,
          field: e.field,
          value: e.value,
          version: e.version,
          status: e.status,
        })),
        financialSnapshot: {
          currency: impact.currency,
          procurementCost: formatMoney(impact.procurementCost),
          expeditingCost: formatMoney(impact.expeditingCost),
          operationalLoss: formatMoney(impact.downtimeCost),
          totalActualLoss: formatMoney(impact.totalActualLoss),
          revenueExposure: formatMoney(impact.revenueExposure),
          arrivalHours: impact.arrivalHours.toString(),
          downtimeHours: impact.downtimeHours.toString(),
          shortageUnits: impact.shortageUnits,
        },
        ...(params.approvedStrategy !== undefined ? { approvedStrategy: params.approvedStrategy } : {}),
        ...(params.approvedExpediteUnits !== undefined ? { approvedExpediteUnits: params.approvedExpediteUnits } : {}),
      },
    });

    await repo.updateCaseOptimistic(
      session.orgId,
      c.caseId,
      c.version,
      { state: next.state, updatedAtIso: now },
      txSession
    );

    const newSnap = next.approvalSnapshots[next.approvalSnapshots.length - 1];
    if (newSnap) {
      await repo.saveSnapshot({ ...newSnap, orgId: session.orgId }, txSession);
    }
    const newEvents = next.auditLog.slice(audit.length);
    await repo.appendAuditEvents(
      newEvents.map((e) => ({ ...e, orgId: session.orgId })),
      txSession
    );

    const out = {
      caseId: c.caseId,
      state: next.state,
      version: next.version,
      snapshot: newSnap,
    };
    if (params.idempotencyKey) {
      await repo.saveIdempotency(session.orgId, scope, params.idempotencyKey, out, txSession);
    }
    return out;
  });

  return result;
}

export async function rejectCaseDecision(
  db: Db,
  session: AuthenticatedSession,
  params: {
    caseId: string;
    expectedVersion: number;
    reason: string;
    timestampIso?: string | undefined;
  }
) {
  const repo = new MongoRepository(db);
  const now = params.timestampIso ?? new Date().toISOString();
  const c = await repo.getCase(session.orgId, params.caseId);
  const snapshots = await repo.listSnapshots(session.orgId, params.caseId);
  const audit = await repo.listAuditEvents(session.orgId, params.caseId);

  const next = transitionCase({
    current: {
      caseId: c.caseId,
      state: c.state,
      version: c.version,
      policyVersion: c.policyVersion,
      approvalSnapshots: snapshots.map((s) => Object.freeze({ ...s })),
      auditLog: audit,
      processedIdempotencyKeys: [],
    },
    toState: "REJECTED",
    actor: toDomainActor(session),
    expectedVersion: params.expectedVersion,
    timestampIso: now,
    reason: params.reason,
  });

  await repo.updateCaseOptimistic(session.orgId, c.caseId, c.version, {
    state: next.state,
    updatedAtIso: now,
  });
  await repo.appendAuditEvents(
    next.auditLog.slice(audit.length).map((e) => ({ ...e, orgId: session.orgId }))
  );
  return { caseId: c.caseId, state: next.state, version: next.version };
}

export async function executeCaseDecision(
  db: Db,
  session: AuthenticatedSession,
  params: {
    caseId: string;
    expectedVersion: number;
    reason: string;
    timestampIso?: string | undefined;
    idempotencyKey?: string | undefined;
  }
) {
  const repo = new MongoRepository(db);
  const scope = "case_execute";
  if (params.idempotencyKey) {
    const cached = await repo.checkIdempotency<Record<string, unknown>>(
      session.orgId,
      scope,
      params.idempotencyKey
    );
    if (cached) return cached;
  }

  const client = await getMongoClient();
  const serverNow = new Date().toISOString();

  const { result } = await withTransactionOrAtomic(client, async (txSession) => {
    const c = await repo.getCase(session.orgId, params.caseId, txSession);
    const allowOverride = c.inventory.isSyntheticAssumption || process.env["NODE_ENV"] === "test";
    const now = allowOverride && params.timestampIso ? params.timestampIso : serverNow;
    const snapshots = await repo.listSnapshots(session.orgId, params.caseId, txSession);
    const audit = await repo.listAuditEvents(session.orgId, params.caseId);
    const allEv = await repo.listEvidence(session.orgId, params.caseId, txSession);

    const activeSnap = snapshots.find((s) => s.status === "ACTIVE");
    const supplier = activeSnap
      ? await repo.getSupplier(session.orgId, params.caseId, activeSnap.approvedSupplierId, txSession)
      : undefined;

    const currentVersions: Record<string, number> = {};
    for (const ev of allEv) {
      currentVersions[ev.id] = ev.version;
    }

    const next = transitionCase({
      current: {
        caseId: c.caseId,
        state: c.state,
        version: c.version,
        policyVersion: c.policyVersion,
        approvalSnapshots: snapshots.map((s) => Object.freeze({ ...s })),
        auditLog: audit,
        processedIdempotencyKeys: [],
      },
      toState: "EXECUTED",
      actor: toDomainActor(session),
      expectedVersion: params.expectedVersion,
      timestampIso: now,
      reason: params.reason,
      currentEvidenceVersions: currentVersions,
      trustedEvidenceRecords: allEv,
      ...(supplier ? { supplier } : {}),
      inventory: c.inventory,
    });

    await repo.updateCaseOptimistic(
      session.orgId,
      c.caseId,
      c.version,
      { state: next.state, updatedAtIso: now },
      txSession
    );
    await repo.appendAuditEvents(
      next.auditLog.slice(audit.length).map((e) => ({ ...e, orgId: session.orgId })),
      txSession
    );

    const out = {
      caseId: c.caseId,
      state: next.state,
      version: next.version,
      simulatedExecutionOnly: true,
    };
    if (params.idempotencyKey) {
      await repo.saveIdempotency(session.orgId, scope, params.idempotencyKey, out, txSession);
    }
    return out;
  });

  return result;
}
