import { describe, expect, it } from "vitest";
import {
  evaluateBomBlastRadius,
  parseBomCsv,
  type BomSkuLine,
} from "../src/domain/bom-rationing.js";
import {
  optimizeMultiSupplierSplit,
  type OptimizableSupplier,
} from "../src/domain/multi-supplier-optimizer.js";
import { computeSupplierQuoteGuardrails } from "../src/domain/quote-guardrails.js";
import {
  computeHaversineKm,
  evaluateCorridorShock,
} from "../src/domain/logistics-corridor.js";

describe("Expansion 1 — Multi-SKU BOM Blast-Radius & Line Rationing (Independent Reference Math)", () => {
  const sampleSkus: readonly BomSkuLine[] = [
    {
      skuId: "SKU-EV-ABS",
      skuName: "EV Regenerative Brake Module",
      componentsPerSku: 2,
      dailyDemandSkus: 200,
      contributionMarginPerSku: 9000,
      revenuePerSku: 28000,
      contractPenaltyPerUnservedSku: 3000,
      priorityOverride: "STANDARD",
    },
    {
      skuId: "SKU-FLEET-STD",
      skuName: "Commercial Fleet Brake Kit",
      componentsPerSku: 1,
      dailyDemandSkus: 400,
      contributionMarginPerSku: 3500,
      revenuePerSku: 12000,
      contractPenaltyPerUnservedSku: 500,
      priorityOverride: "STANDARD",
    },
    {
      skuId: "SKU-SPARE-AFT",
      skuName: "Aftermarket Spare Replacement",
      componentsPerSku: 1,
      dailyDemandSkus: 200,
      contributionMarginPerSku: 1000,
      revenuePerSku: 4500,
      contractPenaltyPerUnservedSku: 0,
      priorityOverride: "STANDARD",
    },
  ];

  it("allocates scarce components by marginal economic value per component and extends runway", () => {
    const res = evaluateBomBlastRadius({
      currency: "INR",
      availableComponentUnits: 3500,
      planningHorizonHours: 120,
      skus: sampleSkus,
    });

    expect(res.unrationedDailyComponentBurn.toNumber()).toBe(1000);
    expect(res.unrationedRunwayHours.toNumber()).toBe(84);
    expect(res.allocations).toHaveLength(3);
    expect(res.allocations[0]?.skuId).toBe("SKU-EV-ABS");
    expect(res.allocations[0]?.allocatedSkus).toBe(1000);
    expect(res.allocations[0]?.action).toBe("FULL_RATE");
    expect(res.allocations[1]?.skuId).toBe("SKU-FLEET-STD");
    expect(res.allocations[1]?.allocatedSkus).toBe(1500);
    expect(res.allocations[1]?.action).toBe("THROTTLE");
    expect(res.allocations[2]?.skuId).toBe("SKU-SPARE-AFT");
    expect(res.allocations[2]?.allocatedSkus).toBe(0);
    expect(res.allocations[2]?.action).toBe("PAUSE_LINE");
    expect(res.totalProtectedMargin.toFixed(2)).toBe("14250000.00");
    expect(res.totalUnservedPenalty.toFixed(2)).toBe("250000.00");
    expect(res.netEconomicGainVsUniformCut.toFixed(2)).toBe("3300000.00");
    expect(res.topPriorityOnlyRunwayHours.toNumber()).toBe(210);
  });

  it("respects CRITICAL priorityOverride, tie-breaks equal yields by skuId, and parses minimal/full CSV", () => {
    const csv = [
      "# comment line",
      "sku,components_per_sku,daily_demand,margin",
      "SKU-B,1,100,4000",
      "SKU-A,1,100,4000",
    ].join("\n");
    const parsedMin = parseBomCsv(csv);
    expect(parsedMin).toHaveLength(2);
    expect(parsedMin[0]?.revenuePerSku).toBe(4000);
    expect(parsedMin[0]?.contractPenaltyPerUnservedSku).toBe(0);

    const firstMin = parsedMin[0];
    const secondMin = parsedMin[1];
    if (!firstMin || !secondMin) throw new Error("Expected 2 parsed SKUs");

    const tieRes = evaluateBomBlastRadius({
      currency: "INR",
      availableComponentUnits: 500,
      planningHorizonHours: 1, // < 1h sub-day horizon where horizonDemandSkus can floor to 0
      skus: [
        { ...firstMin, skuName: "   ", dailyDemandSkus: 10 },
        { ...secondMin, priorityOverride: "CRITICAL", dailyDemandSkus: 10 },
      ],
    });
    expect(tieRes.allocations[0]?.skuId).toBe("SKU-A");
    expect(tieRes.allocations[1]?.fillRatePct.toNumber()).toBe(100);

    const equalYield = evaluateBomBlastRadius({
      currency: "INR",
      availableComponentUnits: 100,
      planningHorizonHours: 24,
      skus: parsedMin,
    });
    expect(equalYield.allocations[0]?.skuId).toBe("SKU-A");
    expect(equalYield.allocations[1]?.skuId).toBe("SKU-B");
  });

  it("validates CSV errors, missing columns, missing row skuId, empty BOM, and duplicate SKU IDs", () => {
    expect(() => parseBomCsv("only-header")).toThrow();
    expect(() => parseBomCsv("skuId,wrongCol\nA,1")).toThrow();
    expect(() =>
      parseBomCsv("skuId,componentsPerSku,dailyDemandSkus,contributionMarginPerSku\n,1,10,100")
    ).toThrow();
    expect(() =>
      evaluateBomBlastRadius({
        currency: "INR",
        availableComponentUnits: 100,
        planningHorizonHours: 24,
        skus: [],
      })
    ).toThrow();
    const baseSku = sampleSkus[0];
    if (!baseSku) throw new Error("Missing sampleSku");
    expect(() =>
      evaluateBomBlastRadius({
        currency: "INR",
        availableComponentUnits: 100,
        planningHorizonHours: 24,
        skus: [{ ...baseSku, skuId: "  " }],
      })
    ).toThrow();
    expect(() =>
      evaluateBomBlastRadius({
        currency: "INR",
        availableComponentUnits: 100,
        planningHorizonHours: 24,
        skus: [baseSku, baseSku],
      })
    ).toThrow();
  });
});

describe("Expansion 2 — N-Supplier Capacity + MOQ + Landed-Cost Split Award Optimizer", () => {
  const suppliers: readonly OptimizableSupplier[] = [
    {
      id: "SUP-FAST",
      name: "Coimbatore Rapid Machining",
      currency: "INR",
      unitPrice: 600,
      freightPerUnit: 40,
      dutyTaxPct: 10,
      toolingSetupCost: 10000,
      moqUnits: 500,
      lotSizeUnits: 100,
      deliveryHours: 36,
      confirmedCapacityUnits: 1500,
      eligibilityStatus: "ELIGIBLE",
    },
    {
      id: "SUP-BULK",
      name: "Pune Precision Forgings",
      currency: "INR",
      unitPrice: 450,
      freightPerUnit: 20,
      dutyTaxPct: 10,
      toolingSetupCost: 15000,
      moqUnits: 1000,
      lotSizeUnits: 100,
      deliveryHours: 78,
      confirmedCapacityUnits: 5000,
      eligibilityStatus: "ELIGIBLE",
    },
  ];

  it("solves multi-supplier bridge + bulk award and outperforms any single supplier", () => {
    const plan = optimizeMultiSupplierSplit({
      currency: "INR",
      requiredQuantityUnits: 5000,
      availableInventoryUnits: 2000,
      dailyConsumptionUnits: 1000,
      approvalDurationHours: 2,
      safetyBufferHours: 0,
      downtimeCostPerHour: 60000,
      suppliers,
      onlyEligible: true,
    });

    expect(plan.status).toBe("OPTIMAL_MULTI_SUPPLIER_SPLIT");
    expect(plan.unfilledShortfallUnits).toBe(0);
    expect(plan.residualDowntimeHours.toNumber()).toBe(0);
    expect(plan.totalLandedProcurementCost.toFixed(2)).toBe("2859000.00");
    expect(plan.savingsVsBestSingleSupplier?.toFixed(2)).toBe("1651000.00");
  });

  it("handles single-supplier optimal, 3-tier secondary capacity, unconfirmed indicative simulation, and no eligible suppliers", () => {
    // Plenty of runway -> single cheapest bulk supplier wins
    const singlePlan = optimizeMultiSupplierSplit({
      currency: "INR",
      requiredQuantityUnits: 4000,
      availableInventoryUnits: 10000,
      dailyConsumptionUnits: 1000,
      approvalDurationHours: 2,
      safetyBufferHours: 4,
      downtimeCostPerHour: 50000,
      suppliers,
    });
    expect(singlePlan.status).toBe("OPTIMAL_SINGLE_SUPPLIER");
    expect(singlePlan.allocations).toHaveLength(1);
    expect(singlePlan.allocations[0]?.supplierId).toBe("SUP-BULK");

    // No eligible suppliers
    const sup0 = suppliers[0];
    const sup1 = suppliers[1];
    if (!sup0 || !sup1) throw new Error("Missing fixture suppliers");
    const emptyPlan = optimizeMultiSupplierSplit({
      currency: "INR",
      requiredQuantityUnits: 2000,
      availableInventoryUnits: 1000,
      dailyConsumptionUnits: 500,
      approvalDurationHours: 2,
      safetyBufferHours: 2,
      downtimeCostPerHour: 20000,
      suppliers: [
        { ...sup0, eligibilityStatus: "BLOCKED" },
        { ...sup1, confirmedCapacityUnits: null },
        { ...sup1, id: "SUP-BADMOQ", confirmedCapacityUnits: 200, moqUnits: 500 },
      ],
      onlyEligible: true,
    });
    expect(emptyPlan.status).toBe("NO_ELIGIBLE_SUPPLIERS");
    expect(emptyPlan.allocations).toHaveLength(0);

    // 3-supplier indicative simulation (onlyEligible: false) with stockout downtime + secondary capacity role
    const threeTier = optimizeMultiSupplierSplit({
      currency: "INR",
      requiredQuantityUnits: 4500,
      availableInventoryUnits: 200, // immediate stockout before arrival
      dailyConsumptionUnits: 1200,
      approvalDurationHours: 2,
      safetyBufferHours: 4,
      downtimeCostPerHour: 30000,
      onlyEligible: false,
      suppliers: [
        { id: "S1", name: "Fast 1", currency: "INR", unitPrice: 500, deliveryHours: 24, confirmedCapacityUnits: 1500, eligibilityStatus: "CONDITIONAL" },
        { id: "S2", name: "Mid 2", currency: "INR", unitPrice: 480, deliveryHours: 48, confirmedCapacityUnits: 1500, eligibilityStatus: "CONDITIONAL" },
        { id: "S3", name: "Cap 3", currency: "INR", unitPrice: 470, deliveryHours: 72, confirmedCapacityUnits: null, eligibilityStatus: "UNVERIFIED" },
      ],
    });
    expect(threeTier.totalAllocatedUnits).toBe(4500);
    expect(threeTier.residualDowntimeHours.toNumber()).toBeGreaterThan(0);

    const threeCapped = optimizeMultiSupplierSplit({
      currency: "INR",
      requiredQuantityUnits: 4500,
      availableInventoryUnits: 5000,
      dailyConsumptionUnits: 1000,
      approvalDurationHours: 2,
      safetyBufferHours: 2,
      downtimeCostPerHour: 20000,
      suppliers: [
        { id: "T1", name: "Tier 1", currency: "INR", unitPrice: 400, deliveryHours: 24, confirmedCapacityUnits: 1500, eligibilityStatus: "ELIGIBLE" },
        { id: "T2", name: "Tier 2", currency: "INR", unitPrice: 420, deliveryHours: 48, confirmedCapacityUnits: 1500, eligibilityStatus: "ELIGIBLE" },
        { id: "T3", name: "Tier 3", currency: "INR", unitPrice: 440, deliveryHours: 72, confirmedCapacityUnits: 1500, eligibilityStatus: "ELIGIBLE" },
      ],
    });
    expect(threeCapped.activeSupplierCount).toBe(3);
    expect(threeCapped.allocations[2]?.role).toBe("SECONDARY_CAPACITY");

    // Required order below every supplier's MOQ throws SPLIT_SOLVER_EMPTY explicitly
    expect(() =>
      optimizeMultiSupplierSplit({
        currency: "INR",
        requiredQuantityUnits: 200,
        availableInventoryUnits: 100,
        dailyConsumptionUnits: 100,
        approvalDurationHours: 2,
        safetyBufferHours: 2,
        downtimeCostPerHour: 10000,
        suppliers,
      })
    ).toThrow(/No feasible supplier allocation/);
  });
});

describe("Expansion 3 — Supplier Counter-Quote Walk-Away Guardrails", () => {
  const baseParams = {
    currency: "INR" as const,
    requiredQuantityUnits: 5000,
    availableInventoryUnits: 5000,
    dailyConsumptionUnits: 1000,
    approvalDurationHours: 2,
    safetyBufferHours: 4,
    downtimeCostPerHour: 50000,
    baselineTotalLoss: 3250000,
  };

  it("covers awaiting quote, within guardrails, price above walk-away, partial capacity, and lead-time cutoff breach", () => {
    const awaiting = computeSupplierQuoteGuardrails({
      ...baseParams,
      candidateDeliveryHours: 48,
    });
    expect(awaiting.evaluationStatus).toBe("AWAITING_QUOTE");
    expect(awaiting.quotedTotalLoss).toBeNull();

    const within = computeSupplierQuoteGuardrails({
      ...baseParams,
      candidateDeliveryHours: 48,
      quotedUnitPrice: 480,
      quotedCapacityUnits: 5000,
    });
    expect(within.evaluationStatus).toBe("WITHIN_GUARDRAILS");
    expect(within.projectedSavingsVsBaseline?.toFixed(2)).toBe("850000.00");

    const partial = computeSupplierQuoteGuardrails({
      ...baseParams,
      candidateDeliveryHours: 48,
      quotedUnitPrice: 480,
      quotedCapacityUnits: 2000,
    });
    expect(partial.evaluationStatus).toBe("PARTIAL_CAPACITY_BRIDGE_CANDIDATE");

    const leadBreach = computeSupplierQuoteGuardrails({
      ...baseParams,
      candidateDeliveryHours: 116, // > maxSafeDeliveryHours (114h)
      quotedUnitPrice: 450,
    });
    expect(leadBreach.evaluationStatus).toBe("LEAD_TIME_BREACHES_CUTOFF");

    const expensive = computeSupplierQuoteGuardrails({
      ...baseParams,
      candidateDeliveryHours: 128,
      quotedUnitPrice: 560,
      quotedCapacityUnits: 5000,
    });
    expect(expensive.evaluationStatus).toBe("PRICE_ABOVE_WALK_AWAY");
  });
});

describe("Expansion 4 — Global Dynamic Logistics & Weather Corridor Shock Engine", () => {
  it("covers SEA, AIR, and ROAD across NOMINAL, MODERATE_DISRUPTION, and SEVERE_CORRIDOR_SHOCK", () => {
    const km = computeHaversineKm(13.0827, 80.2707, 18.5204, 73.8567);
    expect(km.toNumber()).toBeGreaterThan(905);

    const calm = { temperatureC: 28, windSpeedKmh: 10, windGustsKmh: 14, precipitationMm: 0 };
    const mod = { temperatureC: 26, windSpeedKmh: 22, windGustsKmh: 33, precipitationMm: 6 };
    const storm = { temperatureC: 24, windSpeedKmh: 40, windGustsKmh: 55, precipitationMm: 20 };

    for (const mode of ["SEA", "AIR", "ROAD"] as const) {
      const n = evaluateCorridorShock({
        corridorMode: mode,
        baseDeliveryHours: 60,
        distanceKm: 600,
        originWeather: calm,
        destinationWeather: calm,
      });
      expect(n.severity).toBe("NOMINAL");
      expect(n.weatherDelayHours.toNumber()).toBe(0);

      const m = evaluateCorridorShock({
        corridorMode: mode,
        baseDeliveryHours: 60,
        distanceKm: 600,
        originWeather: mod,
        destinationWeather: calm,
        baseSafeCutoffHours: 18,
      });
      expect(m.severity).toBe("MODERATE_DISRUPTION");
      expect(m.weatherDelayHours.toNumber()).toBeGreaterThan(0);

      const s = evaluateCorridorShock({
        corridorMode: mode,
        baseDeliveryHours: 60,
        distanceKm: 600,
        originWeather: calm,
        destinationWeather: storm,
        baseSafeCutoffHours: -12, // already expired negative cutoff clamps safely to 0
      });
      expect(s.severity).toBe("SEVERE_CORRIDOR_SHOCK");
      expect(s.shockedSafeCutoffHours.toNumber()).toBe(0);
      expect(s.weatherDelayHours.toNumber()).toBeGreaterThan(m.weatherDelayHours.toNumber());
    }
  });
});
