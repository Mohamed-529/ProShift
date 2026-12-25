import { Decimal, nonNegative, positive, roundMoney } from "./money.js";
import type { CurrencyCode } from "./types.js";

export type QuoteGuardrailStatus =
  | "AWAITING_QUOTE"
  | "WITHIN_GUARDRAILS"
  | "PRICE_ABOVE_WALK_AWAY"
  | "LEAD_TIME_BREACHES_CUTOFF"
  | "PARTIAL_CAPACITY_BRIDGE_CANDIDATE";

export interface SupplierQuoteGuardrailResult {
  readonly currency: CurrencyCode;
  readonly coverageHours: Decimal;
  readonly maxSafeDeliveryHours: Decimal;
  readonly candidateArrivalHours: Decimal;
  readonly projectedDowntimeHours: Decimal;
  readonly projectedDowntimeCost: Decimal;
  readonly maxWalkAwayUnitPrice: Decimal;
  readonly evaluationStatus: QuoteGuardrailStatus;
  readonly quotedTotalLoss: Decimal | null;
  readonly projectedSavingsVsBaseline: Decimal | null;
}

/**
 * Computes buyer-internal walk-away price & lead-time guardrails for a supplier counter-quote.
 * Never expose maxWalkAwayUnitPrice on unauthenticated public supplier endpoints.
 */
export function computeSupplierQuoteGuardrails(input: {
  readonly currency: CurrencyCode;
  readonly requiredQuantityUnits: Decimal.Value;
  readonly availableInventoryUnits: Decimal.Value;
  readonly dailyConsumptionUnits: Decimal.Value;
  readonly approvalDurationHours: Decimal.Value;
  readonly safetyBufferHours: Decimal.Value;
  readonly downtimeCostPerHour: Decimal.Value;
  readonly baselineTotalLoss: Decimal.Value;
  readonly candidateDeliveryHours: Decimal.Value;
  readonly quotedUnitPrice?: Decimal.Value | null | undefined;
  readonly quotedCapacityUnits?: Decimal.Value | null | undefined;
}): SupplierQuoteGuardrailResult {
  const reqQty = positive(input.requiredQuantityUnits, "requiredQuantityUnits");
  const availInv = nonNegative(input.availableInventoryUnits, "availableInventoryUnits");
  const dailyBurn = positive(input.dailyConsumptionUnits, "dailyConsumptionUnits");
  const approvalHrs = nonNegative(input.approvalDurationHours, "approvalDurationHours");
  const safetyHrs = nonNegative(input.safetyBufferHours, "safetyBufferHours");
  const downtimeRate = nonNegative(input.downtimeCostPerHour, "downtimeCostPerHour");
  const baselineLoss = nonNegative(input.baselineTotalLoss, "baselineTotalLoss");
  const deliveryHrs = nonNegative(input.candidateDeliveryHours, "candidateDeliveryHours");

  const hourlyBurn = dailyBurn.div(24);
  const coverageHours = availInv.div(hourlyBurn);
  const maxSafeDeliveryHours = Decimal.max(0, coverageHours.minus(approvalHrs).minus(safetyHrs));
  const candidateArrivalHours = deliveryHrs.plus(approvalHrs);
  const projectedDowntimeHours = Decimal.max(0, candidateArrivalHours.minus(coverageHours));
  const projectedDowntimeCost = roundMoney(projectedDowntimeHours.mul(downtimeRate));

  const remainingProcurementBudget = Decimal.max(0, baselineLoss.minus(projectedDowntimeCost));
  const maxWalkAwayUnitPrice = remainingProcurementBudget
    .div(reqQty)
    .toDecimalPlaces(2, Decimal.ROUND_FLOOR);

  if (input.quotedUnitPrice === undefined || input.quotedUnitPrice === null) {
    return {
      currency: input.currency,
      coverageHours,
      maxSafeDeliveryHours,
      candidateArrivalHours,
      projectedDowntimeHours,
      projectedDowntimeCost,
      maxWalkAwayUnitPrice,
      evaluationStatus: "AWAITING_QUOTE",
      quotedTotalLoss: null,
      projectedSavingsVsBaseline: null,
    };
  }

  const qPrice = nonNegative(input.quotedUnitPrice, "quotedUnitPrice");
  const qCap =
    input.quotedCapacityUnits !== undefined && input.quotedCapacityUnits !== null
      ? nonNegative(input.quotedCapacityUnits, "quotedCapacityUnits")
      : reqQty;

  const quotedProcurement = roundMoney(reqQty.mul(qPrice));
  const quotedTotalLoss = roundMoney(quotedProcurement.plus(projectedDowntimeCost));
  const projectedSavingsVsBaseline = roundMoney(baselineLoss.minus(quotedTotalLoss));

  let evaluationStatus: QuoteGuardrailStatus = "WITHIN_GUARDRAILS";
  if (qPrice.gt(maxWalkAwayUnitPrice)) {
    evaluationStatus = "PRICE_ABOVE_WALK_AWAY";
  } else if (qCap.lt(reqQty)) {
    evaluationStatus = "PARTIAL_CAPACITY_BRIDGE_CANDIDATE";
  } else if (deliveryHrs.gt(maxSafeDeliveryHours)) {
    evaluationStatus = "LEAD_TIME_BREACHES_CUTOFF";
  }

  return {
    currency: input.currency,
    coverageHours,
    maxSafeDeliveryHours,
    candidateArrivalHours,
    projectedDowntimeHours,
    projectedDowntimeCost,
    maxWalkAwayUnitPrice,
    evaluationStatus,
    quotedTotalLoss,
    projectedSavingsVsBaseline,
  };
}
