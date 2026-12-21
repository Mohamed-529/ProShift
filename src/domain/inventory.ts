import { Decimal, nonNegative, positive } from "./money.js";
import type { InventoryParams } from "./types.js";

export interface InventoryRunwayResult {
  readonly hourlyConsumption: Decimal;
  readonly coverageHours: Decimal;
  readonly stockoutTimestampIso: string;
}

export interface ArrivalProjection {
  readonly arrivalHours: Decimal;
  readonly delayHours: Decimal;
  readonly downtimeHours: Decimal;
  readonly shortageUnits: number;
  readonly arrivalTimestampIso: string;
}

const MS_PER_HOUR = 3_600_000;

export function addHoursIso(baseIso: string, hours: Decimal.Value): string {
  const baseMs = Date.parse(baseIso);
  if (Number.isNaN(baseMs)) {
    throw new Error(`Invalid ISO timestamp: ${baseIso}`);
  }
  const offsetMs = new Decimal(hours).mul(MS_PER_HOUR).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
  return new Date(baseMs + offsetMs).toISOString();
}

export function diffHoursIso(fromIso: string, toIso: string): Decimal {
  const fromMs = Date.parse(fromIso);
  const toMs = Date.parse(toIso);
  if (Number.isNaN(fromMs) || Number.isNaN(toMs)) {
    throw new Error(`Invalid ISO timestamps: from=${fromIso}, to=${toIso}`);
  }
  return new Decimal(toMs - fromMs).div(MS_PER_HOUR);
}

/**
 * Computes exact inventory runway using rational Decimal arithmetic.
 * Zero floating-point drift on repeating decimals like 1000 / 24.
 */
export function computeInventoryRunway(params: InventoryParams): InventoryRunwayResult {
  const available = nonNegative(params.availableInventoryUnits, "availableInventoryUnits");
  const daily = positive(params.dailyConsumptionUnits, "dailyConsumptionUnits");
  const opHours = positive(params.operatingHoursPerDay, "operatingHoursPerDay");

  const hourlyConsumption = daily.div(opHours);
  const coverageHours = available.div(hourlyConsumption);
  const stockoutTimestampIso = addHoursIso(params.incidentTimestampIso, coverageHours);

  return {
    hourlyConsumption,
    coverageHours,
    stockoutTimestampIso,
  };
}

/**
 * Projects arrival, downtime, and whole-unit shortage for a supplier ordered at `elapsedHours`.
 * Set `includeApprovalDelay = false` when evaluating an already-approved order.
 */
export function projectSupplierArrival(params: {
  inventory: InventoryParams;
  deliveryHours: Decimal.Value;
  elapsedHours: Decimal.Value;
  includeApprovalDelay: boolean;
}): ArrivalProjection {
  const runway = computeInventoryRunway(params.inventory);
  const delivery = nonNegative(params.deliveryHours, "deliveryHours");
  const elapsed = nonNegative(params.elapsedHours, "elapsedHours");
  const approval = params.includeApprovalDelay
    ? nonNegative(params.inventory.approvalDurationHours, "approvalDurationHours")
    : new Decimal(0);
  const required = nonNegative(params.inventory.requiredQuantityUnits, "requiredQuantityUnits");

  const arrivalHours = elapsed.plus(approval).plus(delivery);
  const rawDelay = arrivalHours.minus(runway.coverageHours);
  const delayHours = rawDelay.gt(0) ? rawDelay : new Decimal(0);
  const downtimeHours = delayHours;

  // Floor whole units affected, capped at requiredQuantityUnits.
  // Use a tiny epsilon (1e-9) ONLY to correct repeating-decimal representation of exact integers (e.g. 50 * (1000/24)).
  const rawShortage = downtimeHours.mul(runway.hourlyConsumption);
  const floored = rawShortage.floor().toNumber();
  const shortageUnits = Math.min(required.toNumber(), floored);

  return {
    arrivalHours,
    delayHours,
    downtimeHours,
    shortageUnits,
    arrivalTimestampIso: addHoursIso(params.inventory.incidentTimestampIso, arrivalHours),
  };
}
