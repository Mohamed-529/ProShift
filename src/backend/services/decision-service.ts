import type { Db } from "mongodb";
import { calculateDecisionDeadline } from "../../domain/deadline.js";
import { buildCaseDependencyGraph } from "../../domain/dependency-graph.js";
import { evaluateAllSuppliers } from "../../domain/eligibility.js";
import { generateTargetedEvidenceRequest } from "../../domain/evidence-request.js";
import { calculateFinancialImpact } from "../../domain/financial.js";
import { computeInventoryRunway, diffHoursIso } from "../../domain/inventory.js";
import { Decimal, formatMoney } from "../../domain/money.js";
import type { EvidenceRequestCandidate } from "../../domain/types.js";
import { evaluateValueOfInformation } from "../../domain/voi.js";
import type { AuthenticatedSession } from "../auth.js";
import { MongoRepository, type PolicyAssumptions } from "../repositories.js";

export const DEFAULT_POLICY_ASSUMPTIONS: PolicyAssumptions = {
  capacityResponseHours: 4,
  capacityAcquisitionCost: 10000,
  capacityConfirmProbability: "0.7",
  qualityCertResponseHours: 6,
  qualityCertAcquisitionCost: 15000,
  qualityCertConfirmProbability: "0.5",
};

function buildDefaultVoICandidates(
  suppliers: Awaited<ReturnType<MongoRepository["listSuppliers"]>>,
  requiredQuantityUnits: Decimal.Value,
  assumptions: PolicyAssumptions = DEFAULT_POLICY_ASSUMPTIONS,
  isSyntheticAssumption = true
): EvidenceRequestCandidate[] {
  const reqQty = Number(requiredQuantityUnits);
  const capProb = new Decimal(assumptions.capacityConfirmProbability);
  const capFailProb = Decimal.max(0, new Decimal(1).minus(capProb));
  const certProb = new Decimal(assumptions.qualityCertConfirmProbability);
  const certFailProb = Decimal.max(0, new Decimal(1).minus(certProb));

  const candidates: EvidenceRequestCandidate[] = [];
  for (const sup of suppliers) {
    if (sup.missingEvidenceFields.includes("capacityUnits")) {
      candidates.push({
        requestId: `REQ-${sup.id}-CAP`,
        supplierId: sup.id,
        missingField: "capacityUnits",
        responseHours: assumptions.capacityResponseHours,
        evidenceAcquisitionCost: assumptions.capacityAcquisitionCost,
        isSyntheticAssumption,
        outcomes: [
          {
            label: "Confirmed capacity",
            probability: capProb.toString(),
            updatedSupplier: {
              ...sup,
              confirmedCapacityUnits: reqQty,
              evidenceStatus: "VERIFIED",
              missingEvidenceFields: sup.missingEvidenceFields.filter((f) => f !== "capacityUnits"),
            },
          },
          { label: "Unavailable", probability: capFailProb.toString(), isInconclusive: true },
        ],
      });
    }
    if (sup.missingEvidenceFields.includes("qualityCert")) {
      candidates.push({
        requestId: `REQ-${sup.id}-CERT`,
        supplierId: sup.id,
        missingField: "qualityCert",
        responseHours: assumptions.qualityCertResponseHours,
        evidenceAcquisitionCost: assumptions.qualityCertAcquisitionCost,
        isSyntheticAssumption,
        outcomes: [
          {
            label: "Valid cert provided",
            probability: certProb.toString(),
            updatedSupplier: {
              ...sup,
              qualityCertStatus: "VERIFIED",
              evidenceStatus: "VERIFIED",
              missingEvidenceFields: sup.missingEvidenceFields.filter((f) => f !== "qualityCert"),
            },
          },
          { label: "Missing/expired", probability: certFailProb.toString(), isInconclusive: true },
        ],
      });
    }
  }
  return candidates;
}

function resolveAuthoritativeClock(
  incidentTimestampIso: string,
  isSyntheticAssumption: boolean,
  opts?: { currentTimestampIso?: string | undefined; elapsedHours?: number | undefined }
): { currentIso: string; elapsed: number } {
  const serverNow = new Date().toISOString();
  const allowOverride = isSyntheticAssumption || process.env["NODE_ENV"] === "test";
  const currentIso =
    allowOverride && opts?.currentTimestampIso !== undefined
      ? opts.currentTimestampIso
      : serverNow;
  const derivedElapsed = Math.max(0, diffHoursIso(incidentTimestampIso, currentIso).toNumber());
  const elapsed =
    allowOverride && opts?.elapsedHours !== undefined
      ? Math.max(0, opts.elapsedHours)
      : derivedElapsed;
  return { currentIso, elapsed };
}

/**
 * Pure read-only case analysis — NEVER mutates case state, version, approval,
 * evidence, recommendations, or audit history. Used by all GET endpoints.
 */
export async function computeCaseAnalysis(
  db: Db,
  session: AuthenticatedSession,
  caseId: string,
  opts?: {
    currentTimestampIso?: string;
    elapsedHours?: number;
    candidates?: readonly EvidenceRequestCandidate[];
  }
) {
  const repo = new MongoRepository(db);
  const c = await repo.getCase(session.orgId, caseId);
  const suppliers = await repo.listSuppliers(session.orgId, caseId);
  const evidence = await repo.listEvidence(session.orgId, caseId);
  const snapshots = await repo.listSnapshots(session.orgId, caseId);

  const runway = computeInventoryRunway(c.inventory);
  const elig = evaluateAllSuppliers(
    suppliers,
    c.inventory.requiredQuantityUnits,
    c.inventory.currency
  );
  const eligibleSuppliers = suppliers.filter((s) =>
    elig.results.some((r) => r.supplierId === s.id && r.status === "ELIGIBLE")
  );

  const { currentIso, elapsed } = resolveAuthoritativeClock(
    c.inventory.incidentTimestampIso,
    c.inventory.isSyntheticAssumption,
    opts
  );

  // Compute immediate and fresh-approval recovery impacts separately for every supplier
  const impacts = suppliers.map((s) => {
    const immediate = calculateFinancialImpact({
      inventory: c.inventory,
      supplier: s,
      elapsedHours: elapsed,
      includeApprovalDelay: false,
    });
    const withFreshApproval = calculateFinancialImpact({
      inventory: c.inventory,
      supplier: s,
      elapsedHours: elapsed,
      includeApprovalDelay: true,
    });
    return {
      supplierId: s.id,
      eligibility: elig.results.find((r) => r.supplierId === s.id)?.status ?? "BLOCKED",
      immediate: {
        arrivalHours: immediate.arrivalHours.toString(),
        downtimeHours: immediate.downtimeHours.toString(),
        shortageUnits: immediate.shortageUnits,
        procurementCost: formatMoney(immediate.procurementCost),
        downtimeCost: formatMoney(immediate.downtimeCost),
        totalActualLoss: formatMoney(immediate.totalActualLoss),
        revenueExposure: formatMoney(immediate.revenueExposure),
      },
      withFreshApproval: {
        arrivalHours: withFreshApproval.arrivalHours.toString(),
        downtimeHours: withFreshApproval.downtimeHours.toString(),
        shortageUnits: withFreshApproval.shortageUnits,
        procurementCost: formatMoney(withFreshApproval.procurementCost),
        downtimeCost: formatMoney(withFreshApproval.downtimeCost),
        totalActualLoss: formatMoney(withFreshApproval.totalActualLoss),
        revenueExposure: formatMoney(withFreshApproval.revenueExposure),
      },
    };
  });

  // Cheapest eligible fallback supplier for deadline & baseline
  const sortedEligible = [...eligibleSuppliers].sort((a, b) => {
    const la = impacts.find((i) => i.supplierId === a.id)?.withFreshApproval.totalActualLoss ?? "0";
    const lb = impacts.find((i) => i.supplierId === b.id)?.withFreshApproval.totalActualLoss ?? "0";
    return Number(la) - Number(lb);
  });
  const fallback = sortedEligible[0] ?? null;

  const deadline = calculateDecisionDeadline({
    inventory: c.inventory,
    fallbackSupplier: fallback,
    currentTimestampIso: currentIso,
  });

  const assumptions = c.policyAssumptions ?? DEFAULT_POLICY_ASSUMPTIONS;
  const candidates =
    opts?.candidates ??
    buildDefaultVoICandidates(
      suppliers,
      c.inventory.requiredQuantityUnits,
      assumptions,
      c.inventory.isSyntheticAssumption
    );
  const voi = evaluateValueOfInformation({
    inventory: c.inventory,
    suppliers,
    candidates,
    elapsedHours: elapsed,
    remainingDecisionHours: deadline.remainingDecisionHours,
  });

  const recommendedSupplierId = fallback?.id ?? null;
  const activeSnap = snapshots.find((s) => s.status === "ACTIVE");
  const graph = buildCaseDependencyGraph({
    caseId: c.caseId,
    componentId: c.inventory.componentId,
    suppliers,
    evidenceRecords: evidence,
    recommendedSupplierId: recommendedSupplierId ?? "NONE",
    approvedSupplierId: activeSnap?.approvedSupplierId,
    approvalSnapshotId: activeSnap?.snapshotId,
  });

  const analysisResult = {
    caseId: c.caseId,
    caseState: c.state,
    caseVersion: c.version,
    inventoryRunway: {
      hourlyConsumption: runway.hourlyConsumption.toFixed(4),
      coverageHours: runway.coverageHours.toString(),
      stockoutTimestampIso: runway.stockoutTimestampIso,
    },
    eligibility: elig,
    deadline: {
      status: deadline.status,
      action: deadline.action,
      totalDecisionWindowHours: deadline.totalDecisionWindowHours?.toString() ?? null,
      remainingDecisionHours: deadline.remainingDecisionHours?.toString() ?? null,
      latestSafeDecisionTimestampIso: deadline.latestSafeDecisionTimestampIso,
      fallbackSupplierId: deadline.fallbackSupplierId,
      reason: deadline.reason,
    },
    voi: {
      baselineSupplierId: voi.baselineSupplierId,
      baselineLoss: voi.baselineLoss ? formatMoney(voi.baselineLoss) : null,
      recommendedAction: voi.recommendedAction,
      rankedRequests: voi.rankedRequests.map((r) => ({
        requestId: r.requestId,
        supplierId: r.supplierId,
        missingField: r.missingField,
        responseHours: r.responseHours.toString(),
        feasibleInWindow: r.feasibleInWindow,
        netVoI: formatMoney(r.netVoI),
        postEvidenceExpectedLoss: formatMoney(r.postEvidenceExpectedLoss),
        acquisitionCost: formatMoney(r.acquisitionCost),
        rank: r.rank,
        explanation: r.explanation,
        isSyntheticAssumption: r.isSyntheticAssumption,
      })),
    },
    impacts,
    recommendedSupplierId,
    dependencyGraph: graph.snapshot(),
  };

  return {
    analysisResult,
    context: {
      caseDoc: c,
      suppliers,
      evidence,
      fallback,
      deadline,
      voi,
      currentIso,
      elapsed,
    },
  };
}

export async function analyzeCase(
  db: Db,
  session: AuthenticatedSession,
  caseId: string,
  opts?: {
    currentTimestampIso?: string;
    elapsedHours?: number;
    candidates?: readonly EvidenceRequestCandidate[];
  }
) {
  const repo = new MongoRepository(db);
  const { analysisResult, context } = await computeCaseAnalysis(db, session, caseId, opts);
  const { caseDoc: c, evidence, fallback, voi } = context;

  // Advance DRAFT/INVESTIGATING/INVALIDATED_REOPENED -> AWAITING_APPROVAL when eligible fallback exists
  let nextCaseState = c.state;
  let nextVersion = c.version;
  if (
    (c.state === "DRAFT" || c.state === "INVESTIGATING" || c.state === "INVALIDATED_REOPENED") &&
    fallback
  ) {
    const nowIso = new Date().toISOString();
    const updated = await repo.updateCaseOptimistic(session.orgId, c.caseId, c.version, {
      state: "AWAITING_APPROVAL",
      updatedAtIso: nowIso,
    });
    nextCaseState = updated.state;
    nextVersion = updated.version;
    await repo.appendAuditEvents([
      {
        orgId: session.orgId,
        eventId: `EVT-${c.caseId}-V${nextVersion}`,
        caseId: c.caseId,
        timestampIso: nowIso,
        actorId: session.userId,
        actorRole: "SUPPLY_CHAIN_ANALYST",
        action: "ANALYSIS_COMPLETED",
        fromState: c.state,
        toState: nextCaseState,
        version: nextVersion,
        evidenceIds: evidence.map((e) => e.id),
        reason: `Recommended ${fallback.id}; VoI action=${voi.recommendedAction}`,
      },
    ]);
  }

  const persisted = {
    ...analysisResult,
    caseState: nextCaseState,
    caseVersion: nextVersion,
  };
  await repo.saveRecommendation(session.orgId, c.caseId, persisted);
  return persisted;
}

export async function generateCaseEvidenceRequest(
  db: Db,
  session: AuthenticatedSession,
  caseId: string,
  language: "EN" | "TA" = "EN",
  opts?: { currentTimestampIso?: string; elapsedHours?: number }
) {
  const { context } = await computeCaseAnalysis(db, session, caseId, opts);
  const { caseDoc: c, suppliers, deadline, voi } = context;

  if (!voi.topRequest) return null;
  const sup = suppliers.find((s) => s.id === voi.topRequest?.supplierId);
  if (!sup) return null;

  const draft = generateTargetedEvidenceRequest({
    supplier: sup,
    componentId: c.inventory.componentId,
    requiredQuantityUnits: Number(c.inventory.requiredQuantityUnits),
    rankedRequest: voi.topRequest,
    deadline,
    currency: c.inventory.currency,
  });

  if (language === "TA") {
    return {
      ...draft,
      language: "TA",
      tamilQuestion: `தயவுசெய்து ${c.inventory.componentId} பாகத்தின் ${Number(c.inventory.requiredQuantityUnits).toLocaleString("en-US")} யூனிட்களுக்கான உறுதிப்படுத்தப்பட்ட ஒதுக்கீட்டை முடிவு நேரத்திற்கு முன் (${draft.responseDeadlineIso ?? "உடனடியாக"}) எழுத்துப்பூர்வமாக உறுதிப்படுத்தவும்.`,
    };
  }
  return { ...draft, language: "EN" };
}
