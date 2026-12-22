import type { Db } from "mongodb";
import {
  evaluateRescuePlan,
  type RescuePlanStatus,
  type RescueStrategyEvaluation,
} from "../../domain/rescue-planner.js";
import type { AuthenticatedSession } from "../auth.js";
import { MongoRepository } from "../repositories.js";

export interface RescuePlanOverrides {
  overrideExpediteQty?: number | undefined;
  expeditePremiumPerUnit?: number | undefined;
  expeditedArrivalHours?: number | undefined;
  fixedExpediteCost?: number | undefined;
  additionalWaitingMinutes?: number | undefined;
  availableEmergencyCapacityUnits?: number | null | undefined;
  revisedArrivalHours?: number | undefined;
  supplierLeadTimeHours?: number | undefined;
  elapsedHours?: number | undefined;
}

export interface SerializedRescueStrategy {
  strategy: RescueStrategyEvaluation["strategy"];
  expeditedUnits: number;
  balanceUnits: number;
  expeditedUnitPrice: string;
  baseProcurementCost: string;
  freightPremiumCost: string;
  fixedExpediteCost: string;
  totalProcurementCost: string;
  residualDowntimeHours: string;
  residualDowntimeCost: string;
  totalOperationalCost: string;
  projectedSavingsVsDelay: string;
  breakEvenFreightPremiumPerUnit: string | null;
  maxTwoDecimalNonLossPremium: string | null;
  timingFlexibilityMinutes: number | null;
  meetsSafetyBuffer: boolean;
  feasibleCapacity: boolean;
  timeline: Array<{
    hour: string;
    label: string;
    inventoryUnits: string;
    event: string;
  }>;
}

export interface SerializedRescuePlan {
  caseId: string;
  caseState: string;
  supplierId: string;
  supplierName: string;
  isSimulationOnly: boolean;
  currency: string;
  hourlyBurn: string;
  coverageHours: string;
  shortageHours: string;
  rawBridgeUnits: number;
  minimumSafeBridgeUnits: number;
  shortfallUnits: number;
  emergencyArrivalWithinRunway: boolean;
  latestSafeConfirmationTimestampIso: string | null;
  status: RescuePlanStatus;
  statusReason: string;
  targetedEvidenceQuestions: readonly string[];
  strategies: SerializedRescueStrategy[];
  recommendedStrategy: SerializedRescueStrategy;
  engineLatencyMs: number;
}

function serializeStrategy(s: RescueStrategyEvaluation): SerializedRescueStrategy {
  return {
    strategy: s.strategy,
    expeditedUnits: s.expeditedUnits,
    balanceUnits: s.balanceUnits,
    expeditedUnitPrice: s.expeditedUnitPrice.toFixed(2),
    baseProcurementCost: s.baseProcurementCost.toFixed(2),
    freightPremiumCost: s.freightPremiumCost.toFixed(2),
    fixedExpediteCost: s.fixedExpediteCost.toFixed(2),
    totalProcurementCost: s.totalProcurementCost.toFixed(2),
    residualDowntimeHours: s.residualDowntimeHours.toString(),
    residualDowntimeCost: s.residualDowntimeCost.toFixed(2),
    totalOperationalCost: s.totalOperationalCost.toFixed(2),
    projectedSavingsVsDelay: s.projectedSavingsVsDelay.toFixed(2),
    breakEvenFreightPremiumPerUnit: s.breakEvenFreightPremiumPerUnit
      ? s.breakEvenFreightPremiumPerUnit.toFixed(2)
      : null,
    maxTwoDecimalNonLossPremium: s.maxTwoDecimalNonLossPremium
      ? s.maxTwoDecimalNonLossPremium.toFixed(2)
      : null,
    timingFlexibilityMinutes: s.timingFlexibilityMinutes,
    meetsSafetyBuffer: s.meetsSafetyBuffer,
    feasibleCapacity: s.feasibleCapacity,
    timeline: s.timeline.map((pt) => ({
      hour: pt.hour.toString(),
      label: pt.label,
      inventoryUnits: pt.inventoryUnits.toString(),
      event: pt.event,
    })),
  };
}

/**
 * Pure read-only Rescue Plan evaluation (never mutates DB state or audit log).
 * Hypothetical overrides mark `isSimulationOnly = true` and `status = "SIMULATION_ONLY"`.
 */
export async function computeRescuePlanForCase(
  db: Db,
  session: AuthenticatedSession,
  caseId: string,
  supplierId?: string,
  overrides?: RescuePlanOverrides
): Promise<SerializedRescuePlan> {
  const t0 = performance.now();
  const repo = new MongoRepository(db);
  const c = await repo.getCase(session.orgId, caseId);
  const suppliers = await repo.listSuppliers(session.orgId, caseId);
  const targetSup =
    (supplierId ? suppliers.find((s) => s.id === supplierId) : undefined) ??
    suppliers.find((s) => s.id === "SUP-B") ??
    suppliers[0];

  if (!targetSup) {
    throw new Error(`No suppliers available for case "${caseId}".`);
  }

  const hasOverrides = Boolean(
    overrides &&
      (overrides.overrideExpediteQty !== undefined ||
        overrides.expeditePremiumPerUnit !== undefined ||
        overrides.expeditedArrivalHours !== undefined ||
        overrides.fixedExpediteCost !== undefined ||
        overrides.additionalWaitingMinutes !== undefined ||
        overrides.availableEmergencyCapacityUnits !== undefined ||
        overrides.revisedArrivalHours !== undefined ||
        overrides.supplierLeadTimeHours !== undefined)
  );

  const allowClockOverride = c.inventory.isSyntheticAssumption || process.env["NODE_ENV"] === "test";
  const derivedElapsed = allowClockOverride
    ? 0
    : Math.max(0, (Date.now() - Date.parse(c.inventory.incidentTimestampIso)) / 3_600_000);
  const effectiveElapsed =
    allowClockOverride && overrides?.elapsedHours !== undefined
      ? Math.max(0, overrides.elapsedHours)
      : Number.isFinite(derivedElapsed)
        ? derivedElapsed
        : 0;

  // Authoritative server-side timing: elapsed + freshApprovalDurationHours + supplierLeadTimeHours
  const effectiveLeadTime = overrides?.supplierLeadTimeHours ?? Number(targetSup.deliveryHours);
  const defaultRevisedArrival =
    effectiveLeadTime + effectiveElapsed + Number(c.inventory.approvalDurationHours);

  const result = evaluateRescuePlan({
    currency: c.inventory.currency,
    availableInventoryUnits: c.inventory.availableInventoryUnits,
    dailyConsumptionUnits: c.inventory.dailyConsumptionUnits,
    orderQuantityUnits: c.inventory.requiredQuantityUnits,
    baseUnitPrice: targetSup.unitPrice,
    expeditePremiumPerUnit: overrides?.expeditePremiumPerUnit ?? 100,
    fixedExpediteCost: overrides?.fixedExpediteCost ?? 0,
    downtimeCostPerHour: c.inventory.downtimeCostPerHour,
    revisedArrivalHours: overrides?.revisedArrivalHours ?? defaultRevisedArrival,
    expeditedArrivalHours: overrides?.expeditedArrivalHours ?? 100,
    safetyBufferHours: c.inventory.safetyBufferHours,
    availableEmergencyCapacityUnits:
      overrides?.availableEmergencyCapacityUnits !== undefined
        ? overrides.availableEmergencyCapacityUnits
        : targetSup.confirmedCapacityUnits,
    customExpediteUnits: overrides?.overrideExpediteQty,
    additionalWaitingMinutes: overrides?.additionalWaitingMinutes,
    incidentTimestampIso: c.inventory.incidentTimestampIso,
    approvalDurationHours: c.inventory.approvalDurationHours,
  });

  let effectiveStatus = result.status;
  if (hasOverrides && result.status === "FEASIBLE_PENDING_APPROVAL") {
    effectiveStatus = "SIMULATION_ONLY";
  } else if (!hasOverrides && c.state === "INVALIDATED_REOPENED" && result.status === "FEASIBLE_PENDING_APPROVAL") {
    effectiveStatus = "INVALIDATED_REOPENED";
  } else if (!hasOverrides && c.state === "APPROVED") {
    effectiveStatus = "APPROVED";
  }

  const strategies = result.strategies.map(serializeStrategy);
  const recommendedStrategy = serializeStrategy(result.recommendedStrategy);
  const engineLatencyMs = Math.max(0.1, Number((performance.now() - t0).toFixed(2)));

  return {
    caseId: c.caseId,
    caseState: c.state,
    supplierId: targetSup.id,
    supplierName: targetSup.name,
    isSimulationOnly: hasOverrides,
    currency: result.currency,
    hourlyBurn: result.hourlyBurn.toString(),
    coverageHours: result.coverageHours.toString(),
    shortageHours: result.shortageHours.toString(),
    rawBridgeUnits: result.rawBridgeUnits,
    minimumSafeBridgeUnits: result.minimumSafeBridgeUnits,
    shortfallUnits: result.shortfallUnits,
    emergencyArrivalWithinRunway: result.emergencyArrivalWithinRunway,
    latestSafeConfirmationTimestampIso: result.latestSafeConfirmationTimestampIso,
    status: effectiveStatus,
    statusReason: result.statusReason,
    targetedEvidenceQuestions: result.targetedEvidenceQuestions,
    strategies,
    recommendedStrategy,
    engineLatencyMs,
  };
}
