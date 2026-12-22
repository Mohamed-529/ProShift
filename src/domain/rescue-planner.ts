import { Decimal, nonNegative, positive, roundMoney } from "./money.js";
import { DomainError, type CurrencyCode } from "./types.js";

export type RescueStrategyType =
  | "ACCEPT_DELAY"
  | "EXPEDITE_ALL"
  | "MINIMUM_SAFE_BRIDGE"
  | "CUSTOM_QUANTITY";

export type RescuePlanStatus =
  | "SIMULATION_ONLY"
  | "EVIDENCE_REQUIRED"
  | "INFEASIBLE"
  | "INFEASIBLE_UNDER_SAFETY_BUFFER"
  | "FEASIBLE_PENDING_APPROVAL"
  | "APPROVED"
  | "INVALIDATED_REOPENED"
  | "ESCALATION_REQUIRED";

export interface RescuePlannerInput {
  readonly currency: CurrencyCode;
  readonly availableInventoryUnits: Decimal.Value;
  readonly dailyConsumptionUnits: Decimal.Value;
  readonly orderQuantityUnits: Decimal.Value;
  readonly baseUnitPrice: Decimal.Value;
  readonly expeditePremiumPerUnit: Decimal.Value;
  readonly fixedExpediteCost: Decimal.Value;
  readonly downtimeCostPerHour: Decimal.Value;
  readonly revisedArrivalHours: Decimal.Value;
  readonly expeditedArrivalHours: Decimal.Value;
  readonly safetyBufferHours: Decimal.Value;
  readonly availableEmergencyCapacityUnits?: Decimal.Value | null | undefined;
  readonly customExpediteUnits?: Decimal.Value | undefined;
  readonly additionalWaitingMinutes?: Decimal.Value | undefined;
  readonly incidentTimestampIso?: string | undefined;
  readonly currentTimestampIso?: string | undefined;
  readonly approvalDurationHours?: Decimal.Value | undefined;
}

export interface TimelinePoint {
  readonly hour: Decimal;
  readonly label: string;
  readonly inventoryUnits: Decimal;
  readonly event: "INITIAL" | "EMERGENCY_ARRIVAL" | "STOCKOUT_START" | "BALANCE_ARRIVAL" | "SAFETY_CUTOFF";
}

export interface RescueStrategyEvaluation {
  readonly strategy: RescueStrategyType;
  readonly expeditedUnits: number;
  readonly balanceUnits: number;
  readonly expeditedUnitPrice: Decimal;
  readonly baseProcurementCost: Decimal;
  readonly freightPremiumCost: Decimal;
  readonly fixedExpediteCost: Decimal;
  readonly totalProcurementCost: Decimal;
  readonly residualDowntimeHours: Decimal;
  readonly residualDowntimeCost: Decimal;
  readonly totalOperationalCost: Decimal;
  readonly projectedSavingsVsDelay: Decimal;
  readonly breakEvenFreightPremiumPerUnit: Decimal | null;
  readonly maxTwoDecimalNonLossPremium: Decimal | null;
  readonly timingFlexibilityMinutes: number | null;
  readonly meetsSafetyBuffer: boolean;
  readonly feasibleCapacity: boolean;
  readonly timeline: readonly TimelinePoint[];
}

export interface RescuePlannerResult {
  readonly currency: CurrencyCode;
  readonly hourlyBurn: Decimal;
  readonly coverageHours: Decimal;
  readonly shortageHours: Decimal;
  readonly rawBridgeUnits: number;
  readonly minimumSafeBridgeUnits: number;
  readonly shortfallUnits: number;
  readonly emergencyArrivalWithinRunway: boolean;
  readonly latestSafeConfirmationTimestampIso: string | null;
  readonly status: RescuePlanStatus;
  readonly statusReason: string;
  readonly targetedEvidenceQuestions: readonly string[];
  readonly strategies: readonly RescueStrategyEvaluation[];
  readonly recommendedStrategy: RescueStrategyEvaluation;
}

function addHoursIsoSafe(iso: string, hours: Decimal): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  return new Date(ms + hours.mul(3_600_000).toNumber()).toISOString();
}

/**
 * Simulates physical inventory across intervals:
 * Initial stock -> Emergency arrival -> Bridge coverage -> Balance arrival.
 * Guarantees non-negative physical stock at every point and captures any pre-emergency
 * or post-bridge downtime.
 */
function simulateShipmentIntervals(params: {
  availableInventory: Decimal;
  hourlyBurn: Decimal;
  orderQuantity: Decimal;
  expeditedUnits: Decimal;
  expeditedArrivalHours: Decimal;
  revisedArrivalHours: Decimal;
  safetyBufferHours: Decimal;
}): {
  residualDowntimeHours: Decimal;
  meetsSafetyBuffer: boolean;
  timeline: TimelinePoint[];
} {
  const {
    availableInventory,
    hourlyBurn,
    orderQuantity,
    expeditedUnits,
    expeditedArrivalHours,
    revisedArrivalHours,
    safetyBufferHours,
  } = params;

  const coverageHours = availableInventory.div(hourlyBurn);
  const points: TimelinePoint[] = [
    {
      hour: new Decimal(0),
      label: "Incident baseline",
      inventoryUnits: availableInventory,
      event: "INITIAL",
    },
  ];

  // Case 1: Zero expedited units -> single delayed shipment at revisedArrivalHours
  if (expeditedUnits.eq(0)) {
    const downtime = Decimal.max(0, revisedArrivalHours.minus(coverageHours));
    const bufferDeficit = revisedArrivalHours.plus(safetyBufferHours).gt(coverageHours);
    if (downtime.gt(0)) {
      points.push({
        hour: coverageHours,
        label: "Inventory depleted",
        inventoryUnits: new Decimal(0),
        event: "STOCKOUT_START",
      });
    }
    points.push({
      hour: revisedArrivalHours,
      label: "Delayed shipment arrival",
      inventoryUnits: orderQuantity,
      event: "BALANCE_ARRIVAL",
    });
    return {
      residualDowntimeHours: downtime,
      meetsSafetyBuffer: !bufferDeficit,
      timeline: points,
    };
  }

  // Case 2: Expedited units arrive at expeditedArrivalHours
  let preEmergencyDowntime = new Decimal(0);
  let stockAtEmergencyArrival: Decimal;
  if (expeditedArrivalHours.gt(coverageHours)) {
    preEmergencyDowntime = expeditedArrivalHours.minus(coverageHours);
    stockAtEmergencyArrival = new Decimal(0);
    points.push({
      hour: coverageHours,
      label: "Pre-emergency stockout",
      inventoryUnits: new Decimal(0),
      event: "STOCKOUT_START",
    });
  } else {
    stockAtEmergencyArrival = availableInventory.minus(expeditedArrivalHours.mul(hourlyBurn));
  }

  const stockAfterEmergency = stockAtEmergencyArrival.plus(expeditedUnits);
  points.push({
    hour: expeditedArrivalHours,
    label: "Schedule A (Emergency bridge) arrives",
    inventoryUnits: stockAfterEmergency,
    event: "EMERGENCY_ARRIVAL",
  });

  // Full order expedited: no delayed balance shipment constraint
  if (expeditedUnits.eq(orderQuantity)) {
    const meetsBuffer = expeditedArrivalHours.plus(safetyBufferHours).lte(coverageHours);
    return {
      residualDowntimeHours: preEmergencyDowntime,
      meetsSafetyBuffer: meetsBuffer,
      timeline: points,
    };
  }

  // Partial shipment: check if bridge lasts until revisedArrivalHours (+ safetyBufferHours)
  const exhaustionHour = expeditedArrivalHours.plus(stockAfterEmergency.div(hourlyBurn));
  const postBridgeDowntime = Decimal.max(0, revisedArrivalHours.minus(exhaustionHour));
  if (postBridgeDowntime.gt(0)) {
    points.push({
      hour: exhaustionHour,
      label: "Bridge stock depleted before balance",
      inventoryUnits: new Decimal(0),
      event: "STOCKOUT_START",
    });
  }
  const balanceUnits = orderQuantity.minus(expeditedUnits);
  const stockAtBalance =
    postBridgeDowntime.gt(0)
      ? balanceUnits
      : stockAfterEmergency.minus(revisedArrivalHours.minus(expeditedArrivalHours).mul(hourlyBurn)).plus(balanceUnits);

  points.push({
    hour: revisedArrivalHours,
    label: "Schedule B (Balance) arrives",
    inventoryUnits: Decimal.max(0, stockAtBalance),
    event: "BALANCE_ARRIVAL",
  });

  const meetsBuffer =
    preEmergencyDowntime.eq(0) &&
    expeditedArrivalHours.plus(safetyBufferHours).lte(coverageHours) &&
    exhaustionHour.gte(revisedArrivalHours.plus(safetyBufferHours));

  return {
    residualDowntimeHours: preEmergencyDowntime.plus(postBridgeDowntime),
    meetsSafetyBuffer: meetsBuffer,
    timeline: points,
  };
}

function evaluateStrategy(params: {
  strategy: RescueStrategyType;
  expeditedUnits: Decimal;
  orderQuantity: Decimal;
  availableInventory: Decimal;
  hourlyBurn: Decimal;
  coverageHours: Decimal;
  baseUnitPrice: Decimal;
  expeditePremiumPerUnit: Decimal;
  fixedExpediteCost: Decimal;
  downtimeCostPerHour: Decimal;
  revisedArrivalHours: Decimal;
  expeditedArrivalHours: Decimal;
  safetyBufferHours: Decimal;
  baselineDowntimeCost: Decimal;
  baselineTotalOperationalCost: Decimal;
  availableEmergencyCapacity: Decimal | null;
}): RescueStrategyEvaluation {
  const {
    strategy,
    expeditedUnits,
    orderQuantity,
    availableInventory,
    hourlyBurn,
    coverageHours,
    baseUnitPrice,
    expeditePremiumPerUnit,
    fixedExpediteCost,
    downtimeCostPerHour,
    revisedArrivalHours,
    expeditedArrivalHours,
    safetyBufferHours,
    baselineDowntimeCost,
    baselineTotalOperationalCost,
    availableEmergencyCapacity,
  } = params;

  if (expeditedUnits.lt(0) || expeditedUnits.gt(orderQuantity)) {
    throw new DomainError(
      "INVALID_EXPEDITE_QUANTITY",
      `Expedited quantity (${expeditedUnits.toString()}) must be between 0 and orderQuantity (${orderQuantity.toString()}).`
    );
  }
  if (!expeditedUnits.isInteger()) {
    throw new DomainError(
      "INVALID_EXPEDITE_QUANTITY",
      `Expedited quantity (${expeditedUnits.toString()}) must be a whole integer.`
    );
  }

  const balanceUnits = orderQuantity.minus(expeditedUnits);
  const sim = simulateShipmentIntervals({
    availableInventory,
    hourlyBurn,
    orderQuantity,
    expeditedUnits,
    expeditedArrivalHours,
    revisedArrivalHours,
    safetyBufferHours,
  });

  // Never double-count base procurement cost: baseProcurementCost = orderQuantity * baseUnitPrice
  const baseProcurementCost = roundMoney(orderQuantity.mul(baseUnitPrice));
  const freightPremiumCost = roundMoney(expeditedUnits.mul(expeditePremiumPerUnit));
  const fixedCost = expeditedUnits.gt(0) ? roundMoney(fixedExpediteCost) : new Decimal(0);
  const totalProcurementCost = roundMoney(
    baseProcurementCost.plus(freightPremiumCost).plus(fixedCost)
  );
  const residualDowntimeCost = roundMoney(sim.residualDowntimeHours.mul(downtimeCostPerHour));
  const totalOperationalCost = roundMoney(totalProcurementCost.plus(residualDowntimeCost));
  const projectedSavingsVsDelay = roundMoney(
    baselineTotalOperationalCost.minus(totalOperationalCost)
  );

  let breakEvenFreightPremiumPerUnit: Decimal | null = null;
  let maxTwoDecimalNonLossPremium: Decimal | null = null;
  if (expeditedUnits.gt(0)) {
    const exactBreakEven = baselineDowntimeCost
      .minus(residualDowntimeCost)
      .minus(fixedCost)
      .div(expeditedUnits);
    breakEvenFreightPremiumPerUnit = exactBreakEven.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    // Largest two-decimal premium p such that p * expeditedUnits <= netDowntimeAvoided
    maxTwoDecimalNonLossPremium = exactBreakEven.toDecimalPlaces(2, Decimal.ROUND_FLOOR);
  }

  // Partial shipments (< orderQuantity) include timingFlexibilityMinutes; full expedite omits it
  let timingFlexibilityMinutes: number | null = null;
  if (expeditedUnits.gt(0) && expeditedUnits.lt(orderQuantity)) {
    timingFlexibilityMinutes = coverageHours
      .plus(expeditedUnits.div(hourlyBurn))
      .minus(revisedArrivalHours)
      .minus(safetyBufferHours)
      .mul(60)
      .toDecimalPlaces(0, Decimal.ROUND_FLOOR)
      .toNumber();
  }

  const feasibleCapacity =
    availableEmergencyCapacity === null || expeditedUnits.lte(availableEmergencyCapacity);

  return {
    strategy,
    expeditedUnits: expeditedUnits.toNumber(),
    balanceUnits: balanceUnits.toNumber(),
    expeditedUnitPrice: roundMoney(baseUnitPrice.plus(expeditePremiumPerUnit)),
    baseProcurementCost,
    freightPremiumCost,
    fixedExpediteCost: fixedCost,
    totalProcurementCost,
    residualDowntimeHours: sim.residualDowntimeHours,
    residualDowntimeCost,
    totalOperationalCost,
    projectedSavingsVsDelay,
    breakEvenFreightPremiumPerUnit,
    maxTwoDecimalNonLossPremium,
    timingFlexibilityMinutes,
    meetsSafetyBuffer: sim.meetsSafetyBuffer,
    feasibleCapacity,
    timeline: sim.timeline,
  };
}

/**
 * Single authoritative Decimal.js Rescue Planner engine (Pillar 4).
 * Zero intermediate rounding; ROUND_CEIL for whole units; ROUND_FLOOR for full minutes.
 */
export function evaluateRescuePlan(input: RescuePlannerInput): RescuePlannerResult {
  const availableInventory = nonNegative(input.availableInventoryUnits, "availableInventoryUnits");
  const dailyConsumption = positive(input.dailyConsumptionUnits, "dailyConsumptionUnits");
  const orderQuantity = positive(input.orderQuantityUnits, "orderQuantityUnits");
  const baseUnitPrice = nonNegative(input.baseUnitPrice, "baseUnitPrice");
  const expeditePremiumPerUnit = nonNegative(
    input.expeditePremiumPerUnit,
    "expeditePremiumPerUnit"
  );
  const fixedExpediteCost = nonNegative(input.fixedExpediteCost, "fixedExpediteCost");
  const downtimeCostPerHour = nonNegative(input.downtimeCostPerHour, "downtimeCostPerHour");
  const revisedArrivalHours = nonNegative(input.revisedArrivalHours, "revisedArrivalHours");
  const expeditedArrivalHours = nonNegative(input.expeditedArrivalHours, "expeditedArrivalHours");
  const safetyBufferHours = nonNegative(input.safetyBufferHours, "safetyBufferHours");
  const waitingHours = nonNegative(input.additionalWaitingMinutes ?? 0, "additionalWaitingMinutes").div(60);

  const effectiveEmergencyArrival = expeditedArrivalHours.plus(waitingHours);
  const availableEmergencyCapacity =
    input.availableEmergencyCapacityUnits !== undefined &&
    input.availableEmergencyCapacityUnits !== null
      ? nonNegative(input.availableEmergencyCapacityUnits, "availableEmergencyCapacityUnits")
      : null;

  const hourlyBurn = dailyConsumption.div(24);
  const coverageHours = availableInventory.div(hourlyBurn);
  const shortageHours = Decimal.max(0, revisedArrivalHours.minus(coverageHours));

  const rawBridgeUnits = Decimal.min(
    orderQuantity,
    Decimal.max(0, revisedArrivalHours.mul(dailyConsumption).div(24).minus(availableInventory))
      .toDecimalPlaces(0, Decimal.ROUND_CEIL)
  ).toNumber();

  const minimumSafeBridgeUnits = Decimal.min(
    orderQuantity,
    Decimal.max(
      0,
      revisedArrivalHours
        .plus(safetyBufferHours)
        .mul(dailyConsumption)
        .div(24)
        .minus(availableInventory)
    ).toDecimalPlaces(0, Decimal.ROUND_CEIL)
  ).toNumber();

  const shortfallUnits =
    availableEmergencyCapacity !== null
      ? Math.max(0, minimumSafeBridgeUnits - availableEmergencyCapacity.toNumber())
      : 0;

  // Compute baseline ACCEPT_DELAY first (zero intermediate rounding)
  const baselineSim = simulateShipmentIntervals({
    availableInventory,
    hourlyBurn,
    orderQuantity,
    expeditedUnits: new Decimal(0),
    expeditedArrivalHours: effectiveEmergencyArrival,
    revisedArrivalHours,
    safetyBufferHours,
  });
  const baselineDowntimeCost = roundMoney(baselineSim.residualDowntimeHours.mul(downtimeCostPerHour));
  const baselineTotalOperationalCost = roundMoney(
    orderQuantity.mul(baseUnitPrice).plus(baselineDowntimeCost)
  );

  const acceptDelay = evaluateStrategy({
    strategy: "ACCEPT_DELAY",
    expeditedUnits: new Decimal(0),
    orderQuantity,
    availableInventory,
    hourlyBurn,
    coverageHours,
    baseUnitPrice,
    expeditePremiumPerUnit,
    fixedExpediteCost,
    downtimeCostPerHour,
    revisedArrivalHours,
    expeditedArrivalHours: effectiveEmergencyArrival,
    safetyBufferHours,
    baselineDowntimeCost,
    baselineTotalOperationalCost,
    availableEmergencyCapacity,
  });

  const expediteAll = evaluateStrategy({
    strategy: "EXPEDITE_ALL",
    expeditedUnits: orderQuantity,
    orderQuantity,
    availableInventory,
    hourlyBurn,
    coverageHours,
    baseUnitPrice,
    expeditePremiumPerUnit,
    fixedExpediteCost,
    downtimeCostPerHour,
    revisedArrivalHours,
    expeditedArrivalHours: effectiveEmergencyArrival,
    safetyBufferHours,
    baselineDowntimeCost,
    baselineTotalOperationalCost,
    availableEmergencyCapacity,
  });

  const minSafeBridge = evaluateStrategy({
    strategy: "MINIMUM_SAFE_BRIDGE",
    expeditedUnits: new Decimal(minimumSafeBridgeUnits),
    orderQuantity,
    availableInventory,
    hourlyBurn,
    coverageHours,
    baseUnitPrice,
    expeditePremiumPerUnit,
    fixedExpediteCost,
    downtimeCostPerHour,
    revisedArrivalHours,
    expeditedArrivalHours: effectiveEmergencyArrival,
    safetyBufferHours,
    baselineDowntimeCost,
    baselineTotalOperationalCost,
    availableEmergencyCapacity,
  });

  const customUnits =
    input.customExpediteUnits !== undefined
      ? new Decimal(input.customExpediteUnits)
      : new Decimal(minimumSafeBridgeUnits);
  const customStrategy = evaluateStrategy({
    strategy: "CUSTOM_QUANTITY",
    expeditedUnits: customUnits,
    orderQuantity,
    availableInventory,
    hourlyBurn,
    coverageHours,
    baseUnitPrice,
    expeditePremiumPerUnit,
    fixedExpediteCost,
    downtimeCostPerHour,
    revisedArrivalHours,
    expeditedArrivalHours: effectiveEmergencyArrival,
    safetyBufferHours,
    baselineDowntimeCost,
    baselineTotalOperationalCost,
    availableEmergencyCapacity,
  });

  const emergencyArrivalWithinRunway = effectiveEmergencyArrival.lte(coverageHours);
  const approvalHrs = nonNegative(input.approvalDurationHours ?? 2, "approvalDurationHours");
  const latestSafeConfirmationHours = coverageHours
    .minus(expeditedArrivalHours)
    .minus(approvalHrs)
    .minus(safetyBufferHours);

  const latestSafeConfirmationTimestampIso = input.incidentTimestampIso
    ? addHoursIsoSafe(input.incidentTimestampIso, latestSafeConfirmationHours)
    : null;

  let status: RescuePlanStatus = "FEASIBLE_PENDING_APPROVAL";
  let statusReason = `Minimum safe bridge of ${minimumSafeBridgeUnits.toLocaleString("en-US")} units avoids ${acceptDelay.residualDowntimeHours.toString()}h downtime.`;
  const targetedEvidenceQuestions: string[] = [];

  if (!emergencyArrivalWithinRunway) {
    status = "INFEASIBLE";
    statusReason = `Emergency arrival (${effectiveEmergencyArrival.toString()}h) exceeds remaining inventory runway (${coverageHours.toString()}h); escalate immediately.`;
  } else if (shortfallUnits > 0) {
    status = "INFEASIBLE_UNDER_SAFETY_BUFFER";
    statusReason = `Available emergency allocation (${availableEmergencyCapacity?.toString() ?? "0"} units) is insufficient for ${minimumSafeBridgeUnits.toLocaleString("en-US")} safe bridge (${shortfallUnits.toLocaleString("en-US")} unit shortfall).`;
  } else if (effectiveEmergencyArrival.plus(safetyBufferHours).gt(coverageHours)) {
    status = "INFEASIBLE_UNDER_SAFETY_BUFFER";
    statusReason = `Emergency arrival (${effectiveEmergencyArrival.toString()}h) + ${safetyBufferHours.toString()}h safety buffer exceeds ${coverageHours.toString()}h runway.`;
  }

  if (minimumSafeBridgeUnits > 0) {
    targetedEvidenceQuestions.push(
      `Confirm written allocation of ${minimumSafeBridgeUnits.toLocaleString("en-US")} emergency units arriving within ${expeditedArrivalHours.toString()}h.`
    );
    targetedEvidenceQuestions.push(
      `Confirm air-freight surcharge does not exceed ₹${minSafeBridge.maxTwoDecimalNonLossPremium?.toFixed(2) ?? "0.00"}/unit break-even ceiling.`
    );
  }

  const strategies = [acceptDelay, expediteAll, minSafeBridge, customStrategy];
  const feasibleStrategies = strategies.filter((s) => s.feasibleCapacity && s.meetsSafetyBuffer);
  const recommendedStrategy =
    feasibleStrategies.sort((a, b) => a.totalOperationalCost.cmp(b.totalOperationalCost))[0] ??
    minSafeBridge;

  return {
    currency: input.currency,
    hourlyBurn,
    coverageHours,
    shortageHours,
    rawBridgeUnits,
    minimumSafeBridgeUnits,
    shortfallUnits,
    emergencyArrivalWithinRunway,
    latestSafeConfirmationTimestampIso,
    status,
    statusReason,
    targetedEvidenceQuestions,
    strategies,
    recommendedStrategy,
  };
}
