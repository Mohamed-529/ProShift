import { calculateFinancialImpact } from "./financial.js";
import { evaluateSupplierEligibility } from "./eligibility.js";
import { Decimal, nonNegative, roundMoney } from "./money.js";
import { DomainError, type EvidenceRequestCandidate, type InventoryParams, type SupplierProfile } from "./types.js";

const PROB_TOLERANCE = new Decimal("0.000001");

export interface RankedEvidenceRequest {
  readonly requestId: string;
  readonly supplierId: string;
  readonly missingField: string;
  readonly responseHours: Decimal;
  readonly feasibleInWindow: boolean;
  readonly baselineLoss: Decimal;
  readonly postEvidenceExpectedLoss: Decimal;
  readonly acquisitionCost: Decimal;
  readonly incrementalWaitingCost: Decimal;
  readonly netVoI: Decimal;
  readonly rank: number;
  readonly explanation: string;
  readonly isSyntheticAssumption: boolean;
}

export interface VoIEvaluationResult {
  readonly baselineSupplierId: string | null;
  readonly baselineLoss: Decimal | null;
  readonly recommendedAction: "REQUEST_EVIDENCE" | "ACT_ON_BASELINE" | "ESCALATE";
  readonly topRequest: RankedEvidenceRequest | null;
  readonly rankedRequests: readonly RankedEvidenceRequest[];
}

/**
 * Validates that outcome probabilities are finite, in [0, 1], and sum to 1 ± 1e-6.
 */
export function validateProbabilities(probabilities: readonly Decimal.Value[]): void {
  if (probabilities.length === 0) {
    throw new DomainError("MISSING_PROBABILITIES", "Evidence request must declare at least one outcome probability.");
  }
  let sum = new Decimal(0);
  for (const p of probabilities) {
    const dec = new Decimal(p);
    if (!dec.isFinite() || dec.lt(0) || dec.gt(1)) {
      throw new DomainError(
        "INVALID_PROBABILITY",
        `Probability must be in [0, 1], received ${String(p)}.`
      );
    }
    sum = sum.plus(dec);
  }
  if (sum.minus(1).abs().gt(PROB_TOLERANCE)) {
    throw new DomainError(
      "PROBABILITY_SUM_ERROR",
      `Outcome probabilities must sum to 1.0 (±1e-6), received ${sum.toString()}.`
    );
  }
}

/**
 * Calculates deterministic Value of Information (VoI) for each candidate evidence request.
 * Prevents double-counting waiting costs by evaluating timed losses directly at responseHours.
 */
export function evaluateValueOfInformation(params: {
  inventory: InventoryParams;
  suppliers: readonly SupplierProfile[];
  candidates: readonly EvidenceRequestCandidate[];
  elapsedHours: Decimal.Value;
  remainingDecisionHours: Decimal | null;
}): VoIEvaluationResult {
  const elapsed = nonNegative(params.elapsedHours, "elapsedHours");

  // 1. Identify currently eligible suppliers and minimum immediate baseline loss
  const eligible = params.suppliers.filter(
    (s) =>
      evaluateSupplierEligibility(
        s,
        params.inventory.requiredQuantityUnits,
        params.inventory.currency
      ).status === "ELIGIBLE"
  );

  if (eligible.length === 0 || params.remainingDecisionHours === null) {
    return {
      baselineSupplierId: null,
      baselineLoss: null,
      recommendedAction: "ESCALATE",
      topRequest: null,
      rankedRequests: [],
    };
  }

  let bestBaselineSupplier: SupplierProfile = eligible[0] as SupplierProfile;
  let baselineLoss = calculateFinancialImpact({
    inventory: params.inventory,
    supplier: bestBaselineSupplier,
    elapsedHours: elapsed,
    includeApprovalDelay: true,
  }).totalActualLoss;

  for (let i = 1; i < eligible.length; i += 1) {
    const sup = eligible[i] as SupplierProfile;
    const impact = calculateFinancialImpact({
      inventory: params.inventory,
      supplier: sup,
      elapsedHours: elapsed,
      includeApprovalDelay: true,
    }).totalActualLoss;
    if (impact.lt(baselineLoss)) {
      baselineLoss = impact;
      bestBaselineSupplier = sup;
    }
  }

  const remainingWindow = params.remainingDecisionHours;

  // 2. Evaluate each candidate evidence request
  const scored: Omit<RankedEvidenceRequest, "rank">[] = params.candidates.map((cand) => {
    validateProbabilities(cand.outcomes.map((o) => o.probability));

    const respHours = nonNegative(cand.responseHours, `${cand.requestId}.responseHours`);
    const acqCost = roundMoney(
      nonNegative(cand.evidenceAcquisitionCost, `${cand.requestId}.evidenceAcquisitionCost`)
    );
    const feasibleInWindow = remainingWindow.gte(0) && respHours.lte(remainingWindow);
    const decisionElapsed = elapsed.plus(respHours);

    // Timed fallback loss at responseHours captures any incremental waiting loss directly
    // (0 if still within safe window before stockout).
    const fallbackAtResponse = calculateFinancialImpact({
      inventory: params.inventory,
      supplier: bestBaselineSupplier,
      elapsedHours: decisionElapsed,
      includeApprovalDelay: true,
    }).totalActualLoss;

    const incrementalWaitingCost = roundMoney(
      Decimal.max(0, fallbackAtResponse.minus(baselineLoss))
    );

    let postEvidenceExpectedLoss = new Decimal(0);
    for (const outcome of cand.outcomes) {
      const prob = new Decimal(outcome.probability);
      if (prob.eq(0)) continue;

      let optimalLoss = fallbackAtResponse;
      if (!outcome.isInconclusive && outcome.updatedSupplier) {
        const updatedElig = evaluateSupplierEligibility(
          outcome.updatedSupplier,
          params.inventory.requiredQuantityUnits,
          params.inventory.currency
        );
        if (updatedElig.status === "ELIGIBLE") {
          const updatedLoss = calculateFinancialImpact({
            inventory: params.inventory,
            supplier: outcome.updatedSupplier,
            elapsedHours: decisionElapsed,
            includeApprovalDelay: true,
          }).totalActualLoss;
          if (updatedLoss.lt(optimalLoss)) {
            optimalLoss = updatedLoss;
          }
        }
      }
      postEvidenceExpectedLoss = postEvidenceExpectedLoss.plus(prob.mul(optimalLoss));
    }

    postEvidenceExpectedLoss = roundMoney(postEvidenceExpectedLoss);
    // Do NOT subtract incrementalWaitingCost a second time — it is already embedded in timed optimalLoss!
    const netVoI = roundMoney(baselineLoss.minus(postEvidenceExpectedLoss).minus(acqCost));

    const explanation = feasibleInWindow
      ? `Baseline ${bestBaselineSupplier.id} loss ${baselineLoss.toFixed(2)} - expected post-evidence loss ${postEvidenceExpectedLoss.toFixed(2)} - acquisition ${acqCost.toFixed(2)} = Net VoI ${netVoI.toFixed(2)}.`
      : `Response ETA (${respHours.toString()}h) exceeds remaining safe window (${remainingWindow.toString()}h); marked infeasible.`;

    return {
      requestId: cand.requestId,
      supplierId: cand.supplierId,
      missingField: cand.missingField,
      responseHours: respHours,
      feasibleInWindow,
      baselineLoss,
      postEvidenceExpectedLoss,
      acquisitionCost: acqCost,
      incrementalWaitingCost,
      netVoI,
      explanation,
      isSyntheticAssumption: cand.isSyntheticAssumption,
    };
  });

  // 3. Deterministic ranking: feasible first, then Net VoI desc, responseHours asc, acqCost asc, requestId asc
  scored.sort((a, b) => {
    if (a.feasibleInWindow !== b.feasibleInWindow) return a.feasibleInWindow ? -1 : 1;
    const voiCmp = b.netVoI.cmp(a.netVoI);
    if (voiCmp !== 0) return voiCmp;
    const respCmp = a.responseHours.cmp(b.responseHours);
    if (respCmp !== 0) return respCmp;
    const costCmp = a.acquisitionCost.cmp(b.acquisitionCost);
    if (costCmp !== 0) return costCmp;
    return a.requestId.localeCompare(b.requestId);
  });

  const rankedRequests: RankedEvidenceRequest[] = scored.map((r, idx) => ({
    ...r,
    rank: idx + 1,
  }));

  const top = rankedRequests[0] ?? null;
  const shouldRequest = top !== null && top.feasibleInWindow && top.netVoI.gt(0);

  return {
    baselineSupplierId: bestBaselineSupplier.id,
    baselineLoss,
    recommendedAction: shouldRequest ? "REQUEST_EVIDENCE" : "ACT_ON_BASELINE",
    topRequest: top,
    rankedRequests,
  };
}
