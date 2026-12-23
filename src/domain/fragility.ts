import { Decimal } from "./money.js";

export type FragilityClassification =
  | "SAFE"
  | "BUFFER_VIOLATED"
  | "PHYSICAL_STOCKOUT"
  | "ECONOMICALLY_DISADVANTAGEOUS"
  | "WOULD_INVALIDATE"
  | "CAPACITY_INFEASIBLE"
  | "INSUFFICIENT_EVIDENCE";

export interface FragilityBaseParams {
  readonly availableInventoryUnits: number;
  readonly dailyConsumptionUnits: number;
  readonly orderQuantityUnits: number;
  readonly originalLeadTimeHours: number;
  readonly revisedSupplierLeadTimeHours: number;
  readonly elapsedHours: number;
  readonly approvalDurationHours: number;
  readonly safetyBufferHours: number;
  readonly emergencyArrivalHours: number;
  readonly confirmedEmergencyCapacityUnits: number | null;
  readonly unitPriceInr: number;
  readonly expeditePremiumPerUnitInr: number;
  readonly fixedExpediteCostInr: number;
  readonly downtimeCostPerHourInr: number;
  readonly qualityCertValid: boolean;
  readonly hasPendingContradiction: boolean;
}

export interface FragilityPerturbations {
  readonly delayDeltaHours?: number | undefined;
  readonly capacityDeltaPct?: number | undefined;
  readonly freightPremiumDelta?: number | undefined;
  readonly consumptionDeltaPct?: number | undefined;
  readonly approvalDeltaHours?: number | undefined;
  readonly overrideExpediteUnits?: number | undefined;
  readonly simulateCertExpiry?: boolean | undefined;
  readonly simulateContradiction?: boolean | undefined;
  readonly simulateDowntimeRatePerHour?: number | undefined;
}

export interface FragilityEvaluationResult {
  readonly classification: FragilityClassification;
  readonly reasons: readonly string[];
  readonly timeline: {
    readonly runwayHours: string;
    readonly originalFallbackCutoffHours: string;
    readonly emergencyConfirmationCutoffHours: string;
    readonly standardArrivalHours: string;
    readonly emergencyArrivalHours: string;
  };
  readonly requiredSplit: {
    readonly emergencyUnits: number;
    readonly balanceUnits: number;
    readonly minimumSafeBridgeUnits: number;
  };
  readonly margins: {
    readonly bufferMarginMinutes: string;
    readonly bufferMarginSeconds: string;
    readonly physicalStockoutMarginHours: string;
    readonly residualDowntimeHours: string;
  };
  readonly economics: {
    readonly acceptDelayTotalInr: string;
    readonly bridgeTotalInr: string;
    readonly savingsVsDelayInr: string;
    readonly incrementalSpendInr: string;
    readonly isEconomicallyTie: boolean;
  };
  readonly boundaries: {
    readonly maxSupplierDelayHours: string | null;
    readonly maxDailyConsumptionRate: string | null;
    readonly minEmergencyCapacityUnits: number;
    readonly maxApprovalDelayHours: string | null;
    readonly breakEvenFreightPremiumPerUnit: string | null;
    readonly nearestUnsafeAllocationUnits: number | null;
  };
  readonly insights: {
    readonly unitCliffMessage: string | null;
    readonly incrementalProtectionMessage: string | null;
  };
}

function fmtDec(d: Decimal, maxDp = 4): string {
  const fixed = d.toDecimalPlaces(maxDp, Decimal.ROUND_HALF_UP).toString();
  return fixed;
}

export function evaluateDecisionFragility(
  base: FragilityBaseParams,
  perturb: FragilityPerturbations = {}
): FragilityEvaluationResult {
  const inv = new Decimal(base.availableInventoryUnits);
  const dailyBurn = new Decimal(base.dailyConsumptionUnits).mul(
    new Decimal(1).plus(new Decimal(perturb.consumptionDeltaPct ?? 0).div(100))
  );
  const orderQty = new Decimal(base.orderQuantityUnits);
  const origLead = new Decimal(base.originalLeadTimeHours);
  const revisedLead = new Decimal(base.revisedSupplierLeadTimeHours).plus(perturb.delayDeltaHours ?? 0);
  const elapsed = new Decimal(base.elapsedHours);
  const approvalDur = new Decimal(base.approvalDurationHours).plus(perturb.approvalDeltaHours ?? 0);
  const buffer = new Decimal(base.safetyBufferHours);
  const emergencyEta = new Decimal(base.emergencyArrivalHours);
  const unitPrice = new Decimal(base.unitPriceInr);
  const premium = Decimal.max(0, new Decimal(base.expeditePremiumPerUnitInr).plus(perturb.freightPremiumDelta ?? 0));
  const fixedCost = new Decimal(base.fixedExpediteCostInr);
  const downtimeRate = new Decimal(perturb.simulateDowntimeRatePerHour ?? base.downtimeCostPerHourInr);

  const standardArrival = elapsed.plus(approvalDur).plus(revisedLead);
  const hourlyBurn = dailyBurn.div(24);
  const runwayHours = hourlyBurn.gt(0) ? inv.div(hourlyBurn) : new Decimal(999_999);
  const origCutoff = runwayHours.minus(origLead).minus(approvalDur).minus(buffer);
  const emergencyCutoff = runwayHours.minus(emergencyEta).minus(approvalDur).minus(buffer);

  // Zero-burn edge case
  if (hourlyBurn.lte(0)) {
    const baseProc = orderQty.mul(unitPrice);
    const qty = perturb.overrideExpediteUnits ?? 0;
    const bridgeProc = baseProc.plus(new Decimal(qty).mul(premium)).plus(qty > 0 ? fixedCost : 0);
    return {
      classification:
        perturb.simulateCertExpiry || perturb.simulateContradiction || !base.qualityCertValid || base.hasPendingContradiction
          ? "WOULD_INVALIDATE"
          : "SAFE",
      reasons: ["Zero daily consumption: no stockout horizon within planning window."],
      timeline: {
        runwayHours: "INF",
        originalFallbackCutoffHours: "INF",
        emergencyConfirmationCutoffHours: "INF",
        standardArrivalHours: fmtDec(standardArrival),
        emergencyArrivalHours: fmtDec(emergencyEta),
      },
      requiredSplit: {
        emergencyUnits: qty,
        balanceUnits: Math.max(0, base.orderQuantityUnits - qty),
        minimumSafeBridgeUnits: 0,
      },
      margins: {
        bufferMarginMinutes: "INF",
        bufferMarginSeconds: "INF",
        physicalStockoutMarginHours: "INF",
        residualDowntimeHours: "0",
      },
      economics: {
        acceptDelayTotalInr: fmtDec(baseProc, 2),
        bridgeTotalInr: fmtDec(bridgeProc, 2),
        savingsVsDelayInr: fmtDec(baseProc.minus(bridgeProc), 2),
        incrementalSpendInr: fmtDec(new Decimal(qty).mul(premium), 2),
        isEconomicallyTie: bridgeProc.eq(baseProc),
      },
      boundaries: {
        maxSupplierDelayHours: null,
        maxDailyConsumptionRate: null,
        minEmergencyCapacityUnits: 0,
        maxApprovalDelayHours: null,
        breakEvenFreightPremiumPerUnit: null,
        nearestUnsafeAllocationUnits: null,
      },
      insights: { unitCliffMessage: null, incrementalProtectionMessage: null },
    };
  }

  const rawMinSafeUnits = Decimal.max(
    0,
    standardArrival.plus(buffer).minus(runwayHours)
  )
    .mul(hourlyBurn)
    .ceil()
    .toNumber();
  const minSafeUnits = Math.min(base.orderQuantityUnits, Math.max(0, rawMinSafeUnits));
  const selectedEmergency =
    perturb.overrideExpediteUnits !== undefined
      ? Math.max(0, Math.min(base.orderQuantityUnits, perturb.overrideExpediteUnits))
      : minSafeUnits;
  const balanceUnits = Math.max(0, base.orderQuantityUnits - selectedEmergency);

  // Full internal Decimal precision (never floored!)
  const coverageAfterBridge = runwayHours.plus(new Decimal(selectedEmergency).div(hourlyBurn));
  const initialStockoutDeficitHours = selectedEmergency === 0
    ? Decimal.max(0, standardArrival.minus(runwayHours))
    : Decimal.max(0, emergencyEta.minus(runwayHours));
  const balanceGapHours =
    balanceUnits > 0 ? Decimal.max(0, standardArrival.minus(coverageAfterBridge)) : new Decimal(0);
  const residualDowntimeHours = initialStockoutDeficitHours.plus(balanceGapHours);

  const bufferMarginHours =
    balanceUnits > 0
      ? coverageAfterBridge.minus(standardArrival).minus(buffer)
      : runwayHours.minus(emergencyEta).minus(buffer);
  const bufferMarginMinutes = bufferMarginHours.mul(60);
  const bufferMarginSeconds = bufferMarginMinutes.mul(60);
  const physicalMarginHours =
    balanceUnits > 0 ? coverageAfterBridge.minus(standardArrival) : runwayHours.minus(emergencyEta);

  // Economics
  const baseProcurement = orderQty.mul(unitPrice);
  const acceptDelayDowntimeHours = Decimal.max(0, standardArrival.minus(runwayHours));
  const acceptDelayTotal = baseProcurement.plus(acceptDelayDowntimeHours.mul(downtimeRate));
  const incrementalSpend = new Decimal(selectedEmergency).mul(premium).plus(selectedEmergency > 0 ? fixedCost : 0);
  const bridgeTotal = baseProcurement.plus(incrementalSpend).plus(residualDowntimeHours.mul(downtimeRate));
  const savingsVsDelay = acceptDelayTotal.minus(bridgeTotal);
  const isEconomicallyTie = savingsVsDelay.eq(0);

  // Exact break-even freight premium per unit
  const avoidedLoss = acceptDelayTotal.minus(baseProcurement).minus(residualDowntimeHours.mul(downtimeRate)).minus(selectedEmergency > 0 ? fixedCost : 0);
  const breakEvenExact =
    selectedEmergency > 0 ? avoidedLoss.div(selectedEmergency) : null;
  const breakEvenFloored =
    breakEvenExact !== null ? breakEvenExact.toDecimalPlaces(2, Decimal.ROUND_FLOOR) : null;

  // Capacity availability under perturbation
  const effectiveCap =
    base.confirmedEmergencyCapacityUnits !== null
      ? Math.floor(
          base.confirmedEmergencyCapacityUnits *
            Math.max(0, 1 + (perturb.capacityDeltaPct ?? 0) / 100)
        )
      : null;

  // Exact boundaries (closed-form)
  const maxSupplierDelayHours = coverageAfterBridge
    .minus(buffer)
    .minus(elapsed)
    .minus(approvalDur)
    .minus(new Decimal(base.revisedSupplierLeadTimeHours));
  const maxApprovalDelayHours = runwayHours
    .minus(emergencyEta)
    .minus(buffer)
    .minus(new Decimal(base.approvalDurationHours));
  // Max daily consumption keeping coverageAfterBridge >= standardArrival + buffer:
  // (inv + selectedEmergency) / (dailyBurn/24) >= standardArrival + buffer
  // => dailyBurn <= 24 * (inv + selectedEmergency) / (standardArrival + buffer)
  const denomHours = standardArrival.plus(buffer);
  const maxDailyConsumptionRate = denomHours.gt(0)
    ? inv.plus(selectedEmergency).mul(24).div(denomHours)
    : null;
  const nearestUnsafeAllocationUnits = minSafeUnits > 0 ? minSafeUnits - 1 : null;

  // Classification precedence
  const reasons: string[] = [];
  let classification: FragilityClassification = "SAFE";

  if (
    perturb.simulateCertExpiry ||
    perturb.simulateContradiction ||
    !base.qualityCertValid ||
    base.hasPendingContradiction
  ) {
    classification = "WOULD_INVALIDATE";
    if (perturb.simulateCertExpiry || !base.qualityCertValid) {
      reasons.push("Quality certificate invalid or expired under simulated stress.");
    }
    if (perturb.simulateContradiction || base.hasPendingContradiction) {
      reasons.push("Material contradiction triggers REVIEW_HOLD / INVALIDATED_REOPENED.");
    }
  } else if (effectiveCap === null) {
    classification = "INSUFFICIENT_EVIDENCE";
    reasons.push("Confirmed emergency capacity proof is missing.");
  } else if (selectedEmergency > effectiveCap) {
    classification = "CAPACITY_INFEASIBLE";
    reasons.push(
      `Required emergency bridge (${selectedEmergency} units) exceeds confirmed capacity (${effectiveCap} units).`
    );
  } else if (residualDowntimeHours.gt(0) || physicalMarginHours.lt(0)) {
    classification = "PHYSICAL_STOCKOUT";
    reasons.push(`Physical stockout occurs (${fmtDec(residualDowntimeHours, 2)}h downtime).`);
  } else if (bufferMarginMinutes.lt(0) || emergencyEta.gt(runwayHours.minus(buffer))) {
    classification = "BUFFER_VIOLATED";
    reasons.push(`Safety buffer (${fmtDec(buffer, 2)}h) violated by ${fmtDec(bufferMarginMinutes.abs(), 2)} min.`);
  } else if (savingsVsDelay.lt(0)) {
    classification = "ECONOMICALLY_DISADVANTAGEOUS";
    reasons.push(
      `Bridge total (${fmtDec(bridgeTotal, 2)}) exceeds delay loss (${fmtDec(acceptDelayTotal, 2)}).`
    );
  } else if (isEconomicallyTie) {
    reasons.push("Exact economic tie with accept-delay baseline.");
  } else {
    reasons.push("All physical, buffer, evidence, and economic constraints satisfied.");
  }

  // Exact insights derived from calculation
  const unitCliffMessage =
    selectedEmergency === minSafeUnits && minSafeUnits > 0 && bufferMarginSeconds.gt(0) && bufferMarginSeconds.lt(120)
      ? `${fmtDec(bufferMarginSeconds, 1)} seconds of additional protection.`
      : null;

  let incrementalProtectionMessage: string | null = null;
  if (selectedEmergency > minSafeUnits && minSafeUnits > 0) {
    const extraUnits = selectedEmergency - minSafeUnits;
    const minMarginMin = runwayHours
      .plus(new Decimal(minSafeUnits).div(hourlyBurn))
      .minus(standardArrival)
      .minus(buffer)
      .mul(60);
    const extraMinutes = bufferMarginMinutes.minus(minMarginMin);
    const extraCost = new Decimal(extraUnits).mul(premium);
    if (extraMinutes.gt(0) && extraCost.gt(0)) {
      const costStr = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(
        extraCost.toNumber()
      );
      incrementalProtectionMessage = `₹${costStr} more buys ${fmtDec(extraMinutes, 2)} extra minutes.`;
    }
  }

  return {
    classification,
    reasons,
    timeline: {
      runwayHours: fmtDec(runwayHours),
      originalFallbackCutoffHours: fmtDec(origCutoff),
      emergencyConfirmationCutoffHours: fmtDec(emergencyCutoff),
      standardArrivalHours: fmtDec(standardArrival),
      emergencyArrivalHours: fmtDec(emergencyEta),
    },
    requiredSplit: {
      emergencyUnits: selectedEmergency,
      balanceUnits,
      minimumSafeBridgeUnits: minSafeUnits,
    },
    margins: {
      bufferMarginMinutes: fmtDec(bufferMarginMinutes),
      bufferMarginSeconds: fmtDec(bufferMarginSeconds),
      physicalStockoutMarginHours: fmtDec(physicalMarginHours),
      residualDowntimeHours: fmtDec(residualDowntimeHours),
    },
    economics: {
      acceptDelayTotalInr: fmtDec(acceptDelayTotal, 2),
      bridgeTotalInr: fmtDec(bridgeTotal, 2),
      savingsVsDelayInr: fmtDec(savingsVsDelay, 2),
      incrementalSpendInr: fmtDec(incrementalSpend, 2),
      isEconomicallyTie,
    },
    boundaries: {
      maxSupplierDelayHours: fmtDec(maxSupplierDelayHours, 2),
      maxDailyConsumptionRate: maxDailyConsumptionRate ? fmtDec(maxDailyConsumptionRate, 2) : null,
      minEmergencyCapacityUnits: minSafeUnits,
      maxApprovalDelayHours: fmtDec(maxApprovalDelayHours, 2),
      breakEvenFreightPremiumPerUnit: breakEvenFloored ? breakEvenFloored.toFixed(2) : null,
      nearestUnsafeAllocationUnits,
    },
    insights: {
      unitCliffMessage,
      incrementalProtectionMessage,
    },
  };
}
