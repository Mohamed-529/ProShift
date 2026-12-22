import { calculateFinancialImpact } from "./financial.js";
import { evaluateSupplierEligibility } from "./eligibility.js";
import { Decimal, nonNegative, roundMoney } from "./money.js";
import {
  DomainError,
  type EvidenceRequestCandidate,
  type InventoryParams,
  type SupplierProfile,
} from "./types.js";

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

export function validateProbabilities(probabilities: readonly Decimal.Value[]): void {
  if (probabilities.length === 0) {
    throw new DomainError(
      "MISSING_PROBABILITIES",
      "Evidence request must declare at least one outcome probability."
    );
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

function findBestEligibleAtTime(
  suppliers: readonly SupplierProfile[],
  inventory: InventoryParams,
  elapsedHours: Decimal
): { supplier: SupplierProfile; loss: Decimal } | null {
  let best: { supplier: SupplierProfile; loss: Decimal } | null = null;
  for (const sup of suppliers) {
    const elig = evaluateSupplierEligibility(
      sup,
      inventory.requiredQuantityUnits,
      inventory.currency
    );
    if (elig.status !== "ELIGIBLE") continue;
    const loss = calculateFinancialImpact({
      inventory,
      supplier: sup,
      elapsedHours,
      includeApprovalDelay: true,
    }).totalActualLoss;
    if (best === null || loss.lt(best.loss)) {
      best = { supplier: sup, loss };
    }
  }
  return best;
}

/**
 * Rebuilds the complete supplier set for an outcome by replacing any superseded
 * supplier record matching `updatedSupplier.id` (never preserving stale data).
 */
function replaceSupplier(
  suppliers: readonly SupplierProfile[],
  updatedSupplier: SupplierProfile
): SupplierProfile[] {
  const next = suppliers.map((s) => (s.id === updatedSupplier.id ? updatedSupplier : s));
  if (!suppliers.some((s) => s.id === updatedSupplier.id)) {
    next.push(updatedSupplier);
  }
  return next;
}

/**
 * Calculates deterministic Value of Information (VoI) for each candidate evidence request.
 * For every outcome, rebuilds the COMPLETE supplier set, re-evaluates eligibility for ALL
 * alternatives at `elapsed + responseHours`, and selects the true minimum eligible loss.
 * Prevents double-counting waiting costs.
 */
export function evaluateValueOfInformation(params: {
  inventory: InventoryParams;
  suppliers: readonly SupplierProfile[];
  candidates: readonly EvidenceRequestCandidate[];
  elapsedHours: Decimal.Value;
  remainingDecisionHours: Decimal | null;
}): VoIEvaluationResult {
  const elapsed = nonNegative(params.elapsedHours, "elapsedHours");

  const baselineBest = findBestEligibleAtTime(params.suppliers, params.inventory, elapsed);
  if (baselineBest === null || params.remainingDecisionHours === null) {
    return {
      baselineSupplierId: null,
      baselineLoss: null,
      recommendedAction: "ESCALATE",
      topRequest: null,
      rankedRequests: [],
    };
  }

  const baselineLoss = baselineBest.loss;
  const remainingWindow = params.remainingDecisionHours;

  const scored: Omit<RankedEvidenceRequest, "rank">[] = params.candidates.map((cand) => {
    validateProbabilities(cand.outcomes.map((o) => o.probability));

    const respHours = nonNegative(cand.responseHours, `${cand.requestId}.responseHours`);
    const acqCost = roundMoney(
      nonNegative(cand.evidenceAcquisitionCost, `${cand.requestId}.evidenceAcquisitionCost`)
    );
    const feasibleInWindow = remainingWindow.gte(0) && respHours.lte(remainingWindow);
    const decisionElapsed = elapsed.plus(respHours);

    const fallbackAtResponse = findBestEligibleAtTime(
      params.suppliers,
      params.inventory,
      decisionElapsed
    );
    const baselineAtResponseLoss = fallbackAtResponse ? fallbackAtResponse.loss : baselineLoss;
    const incrementalWaitingCost = roundMoney(
      Decimal.max(0, baselineAtResponseLoss.minus(baselineLoss))
    );

    let postEvidenceExpectedLoss = new Decimal(0);
    let outcomeInfeasible = false;

    for (const outcome of cand.outcomes) {
      const prob = new Decimal(outcome.probability);
      if (prob.eq(0)) continue;

      // Rebuild complete supplier set for this outcome (replacing superseded supplier!)
      const outcomeSuppliers =
        !outcome.isInconclusive && outcome.updatedSupplier
          ? replaceSupplier(params.suppliers, outcome.updatedSupplier)
          : params.suppliers;

      const bestInOutcome = findBestEligibleAtTime(
        outcomeSuppliers,
        params.inventory,
        decisionElapsed
      );

      if (bestInOutcome === null) {
        outcomeInfeasible = true;
        break;
      }

      postEvidenceExpectedLoss = postEvidenceExpectedLoss.plus(
        prob.mul(bestInOutcome.loss)
      );
    }

    postEvidenceExpectedLoss = roundMoney(postEvidenceExpectedLoss);
    const netVoI = outcomeInfeasible
      ? new Decimal(0)
      : roundMoney(baselineLoss.minus(postEvidenceExpectedLoss).minus(acqCost));
    const effectiveFeasible = feasibleInWindow && !outcomeInfeasible;

    const explanation = outcomeInfeasible
      ? "At least one outcome leaves zero eligible suppliers; escalation required."
      : effectiveFeasible
        ? `Baseline ${baselineBest.supplier.id} loss ${baselineLoss.toFixed(2)} - expected post-evidence loss ${postEvidenceExpectedLoss.toFixed(2)} - acquisition ${acqCost.toFixed(2)} = Net VoI ${netVoI.toFixed(2)}.`
        : `Response ETA (${respHours.toString()}h) exceeds remaining safe window (${remainingWindow.toString()}h); marked infeasible.`;

    return {
      requestId: cand.requestId,
      supplierId: cand.supplierId,
      missingField: cand.missingField,
      responseHours: respHours,
      feasibleInWindow: effectiveFeasible,
      baselineLoss,
      postEvidenceExpectedLoss,
      acquisitionCost: acqCost,
      incrementalWaitingCost,
      netVoI,
      explanation,
      isSyntheticAssumption: cand.isSyntheticAssumption,
    };
  });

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
    baselineSupplierId: baselineBest.supplier.id,
    baselineLoss,
    recommendedAction: shouldRequest ? "REQUEST_EVIDENCE" : "ACT_ON_BASELINE",
    topRequest: top,
    rankedRequests,
  };
}
