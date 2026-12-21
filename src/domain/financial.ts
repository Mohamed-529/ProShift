import { assertSameCurrency, Decimal, nonNegative, roundMoney } from "./money.js";
import { projectSupplierArrival } from "./inventory.js";
import type { CurrencyCode, InventoryParams, SupplierProfile } from "./types.js";

export interface FinancialImpactBreakdown {
  readonly supplierId: string;
  readonly currency: CurrencyCode;
  readonly procurementCost: Decimal;
  readonly expeditingCost: Decimal;
  readonly downtimeCost: Decimal;
  readonly acquisitionCost: Decimal;
  readonly incrementalWaitingCost: Decimal;
  readonly totalActualLoss: Decimal;
  /** Always reported separately from totalActualLoss — NEVER summed together. */
  readonly revenueExposure: Decimal;
  readonly arrivalHours: Decimal;
  readonly downtimeHours: Decimal;
  readonly shortageUnits: number;
  readonly isSyntheticAssumption: boolean;
}

/**
 * Computes exact decimal-safe recovery cost and operational impact for a supplier.
 * Separates revenueExposure from totalActualLoss and prevents double-counting waiting costs.
 */
export function calculateFinancialImpact(params: {
  inventory: InventoryParams;
  supplier: SupplierProfile;
  elapsedHours: Decimal.Value;
  includeApprovalDelay: boolean;
  acquisitionCost?: Decimal.Value;
  incrementalWaitingCost?: Decimal.Value;
}): FinancialImpactBreakdown {
  assertSameCurrency(
    params.inventory.currency,
    params.supplier.currency,
    `financial impact for ${params.supplier.id}`
  );

  const qty = nonNegative(params.inventory.requiredQuantityUnits, "requiredQuantityUnits");
  const unitPrice = nonNegative(params.supplier.unitPrice, "unitPrice");
  const expeditingCost = roundMoney(nonNegative(params.supplier.expeditingCost ?? 0, "expeditingCost"));
  const downtimeCostPerHour = nonNegative(params.inventory.downtimeCostPerHour, "downtimeCostPerHour");
  const revPerUnit = nonNegative(params.inventory.revenueExposurePerUnit, "revenueExposurePerUnit");
  const acquisitionCost = roundMoney(nonNegative(params.acquisitionCost ?? 0, "acquisitionCost"));
  const incrementalWaitingCost = roundMoney(
    nonNegative(params.incrementalWaitingCost ?? 0, "incrementalWaitingCost")
  );

  const arrival = projectSupplierArrival({
    inventory: params.inventory,
    deliveryHours: params.supplier.deliveryHours,
    elapsedHours: params.elapsedHours,
    includeApprovalDelay: params.includeApprovalDelay,
  });

  const procurementCost = roundMoney(qty.mul(unitPrice));
  const downtimeCost = roundMoney(arrival.downtimeHours.mul(downtimeCostPerHour));
  const totalActualLoss = roundMoney(
    procurementCost
      .plus(expeditingCost)
      .plus(downtimeCost)
      .plus(acquisitionCost)
      .plus(incrementalWaitingCost)
  );
  const revenueExposure = roundMoney(new Decimal(arrival.shortageUnits).mul(revPerUnit));

  return {
    supplierId: params.supplier.id,
    currency: params.inventory.currency,
    procurementCost,
    expeditingCost,
    downtimeCost,
    acquisitionCost,
    incrementalWaitingCost,
    totalActualLoss,
    revenueExposure,
    arrivalHours: arrival.arrivalHours,
    downtimeHours: arrival.downtimeHours,
    shortageUnits: arrival.shortageUnits,
    isSyntheticAssumption: params.inventory.isSyntheticAssumption,
  };
}

export function calculateAvoidedCost(
  baselineLoss: Decimal.Value,
  selectedLoss: Decimal.Value
): Decimal {
  return roundMoney(new Decimal(baselineLoss).minus(selectedLoss));
}
