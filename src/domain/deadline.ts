import {
  addHoursIso,
  computeInventoryRunway,
  diffHoursIso,
  projectSupplierArrival,
} from "./inventory.js";
import { Decimal, nonNegative } from "./money.js";
import type { InventoryParams, SupplierProfile } from "./types.js";

export type DeadlineStatus =
  | "SAFE_WINDOW_OPEN"
  | "DEADLINE_EXPIRED"
  | "NO_FEASIBLE_FALLBACK";

export type DeadlineAction =
  | "REQUEST_EVIDENCE"
  | "WAIT"
  | "ACT_NOW"
  | "ESCALATE";

export interface DecisionDeadlineResult {
  readonly status: DeadlineStatus;
  readonly action: DeadlineAction;
  readonly coverageHours: Decimal;
  readonly stockoutTimestampIso: string;
  readonly fallbackSupplierId: string | null;
  readonly fallbackDeliveryHours: Decimal | null;
  readonly totalDecisionWindowHours: Decimal | null;
  readonly remainingDecisionHours: Decimal | null;
  readonly latestSafeDecisionTimestampIso: string | null;
  readonly counterfactualLateArrivalHours: Decimal | null;
  readonly counterfactualLateDowntimeHours: Decimal | null;
  readonly reason: string;
}

/**
 * Dynamic decision deadline engine with injectable clock (`currentTimestampIso`).
 * Clearly separates safe operational decision deadlines from stockout timestamps
 * and hypothetical late-action counterfactuals.
 */
export function calculateDecisionDeadline(params: {
  inventory: InventoryParams;
  fallbackSupplier: SupplierProfile | null;
  currentTimestampIso: string;
  hasPositiveVoIRequest?: boolean;
  topResponseHours?: Decimal.Value | null;
  counterfactualOrderAtElapsedHours?: Decimal.Value | null;
}): DecisionDeadlineResult {
  const runway = computeInventoryRunway(params.inventory);

  if (!params.fallbackSupplier) {
    return {
      status: "NO_FEASIBLE_FALLBACK",
      action: "ESCALATE",
      coverageHours: runway.coverageHours,
      stockoutTimestampIso: runway.stockoutTimestampIso,
      fallbackSupplierId: null,
      fallbackDeliveryHours: null,
      totalDecisionWindowHours: null,
      remainingDecisionHours: null,
      latestSafeDecisionTimestampIso: null,
      counterfactualLateArrivalHours: null,
      counterfactualLateDowntimeHours: null,
      reason: "No verified eligible fallback supplier exists; escalate immediately.",
    };
  }

  const fallbackDelivery = nonNegative(
    params.fallbackSupplier.deliveryHours,
    `${params.fallbackSupplier.id}.deliveryHours`
  );
  const approvalHrs = nonNegative(params.inventory.approvalDurationHours, "approvalDurationHours");
  const bufferHrs = nonNegative(params.inventory.safetyBufferHours, "safetyBufferHours");

  const totalWindow = runway.coverageHours
    .minus(fallbackDelivery)
    .minus(approvalHrs)
    .minus(bufferHrs);

  const latestSafeIso = addHoursIso(params.inventory.incidentTimestampIso, totalWindow);
  const remaining = diffHoursIso(params.currentTimestampIso, latestSafeIso);

  let cfArrival: Decimal | null = null;
  let cfDowntime: Decimal | null = null;
  if (params.counterfactualOrderAtElapsedHours !== undefined && params.counterfactualOrderAtElapsedHours !== null) {
    const cf = projectSupplierArrival({
      inventory: params.inventory,
      deliveryHours: fallbackDelivery,
      elapsedHours: params.counterfactualOrderAtElapsedHours,
      includeApprovalDelay: true,
    });
    cfArrival = cf.arrivalHours;
    cfDowntime = cf.downtimeHours;
  }

  if (remaining.lt(0)) {
    return {
      status: "DEADLINE_EXPIRED",
      action: "ESCALATE",
      coverageHours: runway.coverageHours,
      stockoutTimestampIso: runway.stockoutTimestampIso,
      fallbackSupplierId: params.fallbackSupplier.id,
      fallbackDeliveryHours: fallbackDelivery,
      totalDecisionWindowHours: totalWindow,
      remainingDecisionHours: remaining,
      latestSafeDecisionTimestampIso: latestSafeIso,
      counterfactualLateArrivalHours: cfArrival,
      counterfactualLateDowntimeHours: cfDowntime,
      reason: `Safe decision cutoff passed (${remaining.toFixed(2)}h remaining). Immediate escalation required.`,
    };
  }

  const hasVoI = params.hasPositiveVoIRequest ?? false;
  const respEta =
    params.topResponseHours !== undefined && params.topResponseHours !== null
      ? nonNegative(params.topResponseHours, "topResponseHours")
      : null;

  let action: DeadlineAction;
  let reason: string;
  if (hasVoI && respEta !== null && respEta.lte(remaining)) {
    action = "REQUEST_EVIDENCE";
    reason = `Safe window open (${remaining.toFixed(2)}h left); positive-VoI evidence expected in ${respEta.toString()}h.`;
  } else if (remaining.eq(0)) {
    action = "ACT_NOW";
    reason = "At exact safe decision cutoff (0.00h remaining); commit to verified fallback now.";
  } else if (hasVoI && respEta !== null && respEta.gt(remaining)) {
    action = "ACT_NOW";
    reason = `Evidence ETA (${respEta.toString()}h) exceeds remaining safe window (${remaining.toFixed(2)}h); act on verified fallback now.`;
  } else if (!hasVoI) {
    action = "ACT_NOW";
    reason = "No positive-VoI evidence request available; commit to verified fallback.";
  } else {
    action = "WAIT";
    reason = `Safe window open (${remaining.toFixed(2)}h remaining).`;
  }

  return {
    status: "SAFE_WINDOW_OPEN",
    action,
    coverageHours: runway.coverageHours,
    stockoutTimestampIso: runway.stockoutTimestampIso,
    fallbackSupplierId: params.fallbackSupplier.id,
    fallbackDeliveryHours: fallbackDelivery,
    totalDecisionWindowHours: totalWindow,
    remainingDecisionHours: remaining,
    latestSafeDecisionTimestampIso: latestSafeIso,
    counterfactualLateArrivalHours: cfArrival,
    counterfactualLateDowntimeHours: cfDowntime,
    reason,
  };
}
