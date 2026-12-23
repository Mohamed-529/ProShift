import fs from "node:fs";
import path from "node:path";
import { Decimal } from "decimal.js";
import { describe, expect, it } from "vitest";
import { evaluateRescuePlan } from "../src/domain/rescue-planner.js";

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Regime =
  | "NORMAL_NO_DELAY"
  | "MINOR_DELAY"
  | "SEVERE_DELAY"
  | "EARLY_ARRIVAL"
  | "PARTIAL_CAPACITY"
  | "LATE_EMERGENCY_ARRIVAL"
  | "HIGH_FREIGHT_PREMIUM"
  | "VARYING_BURN_RATE"
  | "INVENTORY_SHORTAGE"
  | "CERT_EXPIRY"
  | "EVIDENCE_UNCERTAINTY"
  | "DELAY_CHEAPER"
  | "FULL_EXPEDITE_CHEAPER";

const REGIME_COUNTS: ReadonlyArray<readonly [Regime, number]> = [
  ["NORMAL_NO_DELAY", 80],
  ["MINOR_DELAY", 80],
  ["SEVERE_DELAY", 100],
  ["EARLY_ARRIVAL", 60],
  ["PARTIAL_CAPACITY", 80],
  ["LATE_EMERGENCY_ARRIVAL", 80],
  ["HIGH_FREIGHT_PREMIUM", 80],
  ["VARYING_BURN_RATE", 80],
  ["INVENTORY_SHORTAGE", 80],
  ["CERT_EXPIRY", 70],
  ["EVIDENCE_UNCERTAINTY", 70],
  ["DELAY_CHEAPER", 70],
  ["FULL_EXPEDITE_CHEAPER", 70],
];

type PolicyName = "CHEAPEST_QUOTED" | "ACCEPT_DELAY" | "EXPEDITE_ALL" | "PROOFSHIFT_SAFE_BRIDGE";

interface ScenarioInput {
  id: string;
  regime: Regime;
  availableInventory: number;
  dailyConsumption: number;
  orderQty: number;
  revisedArrivalHours: number;
  emergencyArrivalHours: number;
  safetyBufferHours: number;
  unitPrice: number;
  cheapestQuotedPrice: number;
  cheapestArrivalHours: number;
  cheapestCertValid: boolean;
  cheapestCapacityOk: boolean;
  expeditePremium: number;
  fixedExpediteCost: number;
  downtimeRate: number;
  confirmedCapacity: number;
  certValid: boolean;
}

interface IndependentEval {
  feasible: boolean;
  totalCost: Decimal | null;
  downtimeHours: number;
  bufferViolated: boolean;
  stockout: boolean;
  unsafeRecommended: boolean;
}

/** Independent Decimal.js financial reference evaluator (separate from production solver). */
function independentDecimalEvaluate(params: {
  availableInventory: number;
  dailyConsumption: number;
  orderQty: number;
  arrivalHours: number;
  emergencyArrivalHours: number;
  safetyBufferHours: number;
  unitPrice: number;
  expeditePremium: number;
  fixedExpediteCost: number;
  downtimeRate: number;
  confirmedCapacity: number;
  certValid: boolean;
  capacityVerified: boolean;
  expeditedUnits: number;
}): IndependentEval {
  const { expeditedUnits } = params;
  const feasible =
    params.certValid &&
    params.capacityVerified &&
    expeditedUnits >= 0 &&
    expeditedUnits <= params.orderQty &&
    expeditedUnits <= params.confirmedCapacity;

  const burn = new Decimal(params.dailyConsumption).div(24);
  const runway = burn.gt(0) ? new Decimal(params.availableInventory).div(burn) : new Decimal(99999);
  const balanceUnits = params.orderQty - expeditedUnits;

  const initGap =
    expeditedUnits > 0
      ? Decimal.max(0, new Decimal(params.emergencyArrivalHours).minus(runway))
      : Decimal.max(0, new Decimal(params.arrivalHours).minus(runway));
  const covAfterBridge = burn.gt(0) ? runway.plus(new Decimal(expeditedUnits).div(burn)) : runway;
  const balanceGap =
    balanceUnits > 0 ? Decimal.max(0, new Decimal(params.arrivalHours).minus(covAfterBridge)) : new Decimal(0);
  const downtime = initGap.plus(balanceGap);
  const bufferViolated =
    balanceUnits > 0
      ? covAfterBridge.lt(new Decimal(params.arrivalHours).plus(params.safetyBufferHours))
      : runway.lt(new Decimal(params.emergencyArrivalHours).plus(params.safetyBufferHours));

  if (!feasible) {
    return {
      feasible: false,
      totalCost: null, // Never assign fake or zero cost to infeasible strategies
      downtimeHours: Number(downtime.toFixed(4)),
      bufferViolated,
      stockout: downtime.gt(0),
      unsafeRecommended: true,
    };
  }

  const proc = new Decimal(params.orderQty).mul(params.unitPrice);
  const freight =
    expeditedUnits > 0
      ? new Decimal(expeditedUnits).mul(params.expeditePremium).plus(params.fixedExpediteCost)
      : new Decimal(0);
  const downtimeCost = downtime.mul(params.downtimeRate);
  const totalCost = proc.plus(freight).plus(downtimeCost).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

  return {
    feasible: true,
    totalCost,
    downtimeHours: Number(downtime.toFixed(4)),
    bufferViolated,
    stockout: downtime.gt(0),
    unsafeRecommended: false,
  };
}

function pairedBootstrapCi(diffs: number[], seed = 99123, resamples = 10_000): [number, number] {
  if (diffs.length === 0) return [0, 0];
  const rng = mulberry32(seed);
  const means: number[] = [];
  for (let b = 0; b < resamples; b += 1) {
    let sum = 0;
    for (let i = 0; i < diffs.length; i += 1) {
      sum += diffs[Math.floor(rng() * diffs.length)] ?? 0;
    }
    means.push(sum / diffs.length);
  }
  means.sort((a, b) => a - b);
  return [
    Math.round(means[Math.floor(resamples * 0.025)] ?? 0),
    Math.round(means[Math.floor(resamples * 0.975)] ?? 0),
  ];
}

describe("IMP-2 — Fair 1,000-Scenario Multi-Regime Strategy Benchmark", () => {
  it("verifies controlled baseline and evaluates 1,000 frozen seeded scenarios fairly across all 4 strategies", () => {
    // 1. Controlled Chennai baseline verification
    const baseline = evaluateRescuePlan({
      currency: "INR",
      availableInventoryUnits: 5000,
      dailyConsumptionUnits: 1000,
      orderQuantityUnits: 5000,
      revisedArrivalHours: 172,
      expeditedArrivalHours: 100,
      safetyBufferHours: 4,
      baseUnitPrice: 650,
      expeditePremiumPerUnit: 100,
      fixedExpediteCost: 0,
      downtimeCostPerHour: 50_000,
    });
    const delayStrat = baseline.strategies.find((s) => s.strategy === "ACCEPT_DELAY");
    const expStrat = baseline.strategies.find((s) => s.strategy === "EXPEDITE_ALL");
    const bridgeStrat = baseline.strategies.find((s) => s.strategy === "MINIMUM_SAFE_BRIDGE");
    if (!delayStrat || !expStrat || !bridgeStrat) throw new Error("Expected baseline strategies missing");

    expect(delayStrat.totalOperationalCost.toNumber()).toBe(5_850_000);
    expect(expStrat.totalOperationalCost.toNumber()).toBe(3_750_000);
    expect(bridgeStrat.totalOperationalCost.toNumber()).toBe(3_483_400);
    expect(bridgeStrat.projectedSavingsVsDelay.toNumber()).toBe(2_366_600);
    expect(expStrat.totalOperationalCost.minus(bridgeStrat.totalOperationalCost).toNumber()).toBe(266_600);
    expect(delayStrat.residualDowntimeHours.minus(bridgeStrat.residualDowntimeHours).toNumber()).toBe(52);

    // 2. Generate frozen 1,000 scenarios across 13 regimes
    const rng = mulberry32(20261222);
    const scenarios: ScenarioInput[] = [];
    let idx = 0;
    for (const [regime, count] of REGIME_COUNTS) {
      for (let i = 0; i < count; i += 1) {
        idx += 1;
        const orderQty = 3000 + Math.floor(rng() * 4000);
        const dailyConsumption = regime === "VARYING_BURN_RATE" ? 600 + Math.floor(rng() * 1200) : 900 + Math.floor(rng() * 300);
        const availableInventory =
          regime === "INVENTORY_SHORTAGE" ? 1500 + Math.floor(rng() * 1500) : 4000 + Math.floor(rng() * 2500);
        const revisedArrivalHours =
          regime === "NORMAL_NO_DELAY" || regime === "EARLY_ARRIVAL"
            ? 72 + Math.floor(rng() * 36)
            : regime === "MINOR_DELAY"
              ? 110 + Math.floor(rng() * 25)
              : 145 + Math.floor(rng() * 60);
        const emergencyArrivalHours =
          regime === "LATE_EMERGENCY_ARRIVAL" ? 115 + Math.floor(rng() * 20) : 80 + Math.floor(rng() * 28);
        const expeditePremium =
          regime === "HIGH_FREIGHT_PREMIUM" || regime === "DELAY_CHEAPER"
            ? 700 + Math.floor(rng() * 900)
            : regime === "FULL_EXPEDITE_CHEAPER"
              ? 20 + Math.floor(rng() * 30)
              : 80 + Math.floor(rng() * 120);
        const fixedExpediteCost = regime === "FULL_EXPEDITE_CHEAPER" ? 0 : Math.floor(rng() * 15_000);
        const downtimeRate = regime === "DELAY_CHEAPER" ? 8_000 + Math.floor(rng() * 12_000) : 40_000 + Math.floor(rng() * 40_000);
        const confirmedCapacity =
          regime === "PARTIAL_CAPACITY" ? Math.floor(orderQty * (0.25 + rng() * 0.35)) : orderQty;
        const certValid = regime === "CERT_EXPIRY" ? false : regime === "EVIDENCE_UNCERTAINTY" ? rng() > 0.4 : true;

        // Genuine stochastic supplier attributes for CHEAPEST_QUOTED (never hardcoded false)
        const cheapestCertValid =
          regime === "CERT_EXPIRY" ? false : regime === "EVIDENCE_UNCERTAINTY" ? rng() > 0.45 : rng() > 0.35;
        const cheapestCapacityOk = regime === "PARTIAL_CAPACITY" ? rng() > 0.6 : rng() > 0.3;
        const cheapestArrivalHours =
          regime === "NORMAL_NO_DELAY" || regime === "EARLY_ARRIVAL"
            ? revisedArrivalHours
            : revisedArrivalHours + Math.floor(rng() * 24);

        scenarios.push({
          id: `SCN-${String(idx).padStart(4, "0")}`,
          regime,
          availableInventory,
          dailyConsumption,
          orderQty,
          revisedArrivalHours,
          emergencyArrivalHours,
          safetyBufferHours: 4,
          unitPrice: 650,
          cheapestQuotedPrice: 610,
          cheapestArrivalHours,
          cheapestCertValid,
          cheapestCapacityOk,
          expeditePremium,
          fixedExpediteCost,
          downtimeRate,
          confirmedCapacity,
          certValid,
        });
      }
    }
    expect(scenarios.length).toBe(1000);

    const stats: Record<
      PolicyName,
      {
        feasibleCosts: number[];
        downtimeLosses: number[];
        downtimes: number[];
        feasibleCount: number;
        stockouts: number;
        bufferViolations: number;
        unsafeRecommendations: number;
        expeditedPcts: number[];
        strictWins: number;
        soleFeasibleWins: number;
        ties: number;
        losses: number;
        infeasible: number;
        regrets: number[];
        optGapsPct: number[];
        losingExamples: Array<{ scenarioId: string; regime: Regime; cost: number; bestFeasibleCost: number }>;
      }
    > = {
      CHEAPEST_QUOTED: {
        feasibleCosts: [], downtimeLosses: [], downtimes: [], feasibleCount: 0, stockouts: 0, bufferViolations: 0,
        unsafeRecommendations: 0, expeditedPcts: [], strictWins: 0, soleFeasibleWins: 0,
        ties: 0, losses: 0, infeasible: 0, regrets: [], optGapsPct: [], losingExamples: [],
      },
      ACCEPT_DELAY: {
        feasibleCosts: [], downtimeLosses: [], downtimes: [], feasibleCount: 0, stockouts: 0, bufferViolations: 0,
        unsafeRecommendations: 0, expeditedPcts: [], strictWins: 0, soleFeasibleWins: 0,
        ties: 0, losses: 0, infeasible: 0, regrets: [], optGapsPct: [], losingExamples: [],
      },
      EXPEDITE_ALL: {
        feasibleCosts: [], downtimeLosses: [], downtimes: [], feasibleCount: 0, stockouts: 0, bufferViolations: 0,
        unsafeRecommendations: 0, expeditedPcts: [], strictWins: 0, soleFeasibleWins: 0,
        ties: 0, losses: 0, infeasible: 0, regrets: [], optGapsPct: [], losingExamples: [],
      },
      PROOFSHIFT_SAFE_BRIDGE: {
        feasibleCosts: [], downtimeLosses: [], downtimes: [], feasibleCount: 0, stockouts: 0, bufferViolations: 0,
        unsafeRecommendations: 0, expeditedPcts: [], strictWins: 0, soleFeasibleWins: 0,
        ties: 0, losses: 0, infeasible: 0, regrets: [], optGapsPct: [], losingExamples: [],
      },
    };

    let noFeasiblePlanScenarios = 0;
    const latenciesMs: number[] = [];
    const pairedBridgeVsCheapest: number[] = [];
    const pairedBridgeVsDelay: number[] = [];
    const pairedBridgeVsExpAll: number[] = [];

    for (const s of scenarios) {
      const t0 = performance.now();
      const plan = evaluateRescuePlan({
        currency: "INR",
        availableInventoryUnits: s.availableInventory,
        dailyConsumptionUnits: s.dailyConsumption,
        orderQuantityUnits: s.orderQty,
        revisedArrivalHours: s.revisedArrivalHours,
        expeditedArrivalHours: s.emergencyArrivalHours,
        safetyBufferHours: s.safetyBufferHours,
        baseUnitPrice: s.unitPrice,
        expeditePremiumPerUnit: s.expeditePremium,
        fixedExpediteCost: s.fixedExpediteCost,
        downtimeCostPerHour: s.downtimeRate,
        availableEmergencyCapacityUnits: s.confirmedCapacity,
      });
      latenciesMs.push(performance.now() - t0);

      const bridgeQty = !s.certValid ? 0 : Math.min(s.confirmedCapacity, plan.minimumSafeBridgeUnits);
      const baseEvalArgs = {
        availableInventory: s.availableInventory,
        dailyConsumption: s.dailyConsumption,
        orderQty: s.orderQty,
        arrivalHours: s.revisedArrivalHours,
        emergencyArrivalHours: s.emergencyArrivalHours,
        safetyBufferHours: s.safetyBufferHours,
        unitPrice: s.unitPrice,
        expeditePremium: s.expeditePremium,
        fixedExpediteCost: s.fixedExpediteCost,
        downtimeRate: s.downtimeRate,
        confirmedCapacity: s.confirmedCapacity,
        certValid: s.certValid,
        capacityVerified: true,
      };

      const cheapestEval = independentDecimalEvaluate({
        ...baseEvalArgs,
        unitPrice: s.cheapestQuotedPrice,
        arrivalHours: s.cheapestArrivalHours,
        certValid: s.cheapestCertValid,
        capacityVerified: s.cheapestCapacityOk,
        confirmedCapacity: s.orderQty,
        expeditedUnits: 0,
      });
      const delayEval = independentDecimalEvaluate({ ...baseEvalArgs, expeditedUnits: 0 });
      const expAllEval = independentDecimalEvaluate({ ...baseEvalArgs, expeditedUnits: s.orderQty });
      const bridgeEval = independentDecimalEvaluate({ ...baseEvalArgs, expeditedUnits: bridgeQty });

      const map: Record<PolicyName, { evalRes: IndependentEval; qty: number }> = {
        CHEAPEST_QUOTED: { evalRes: cheapestEval, qty: 0 },
        ACCEPT_DELAY: { evalRes: delayEval, qty: 0 },
        EXPEDITE_ALL: { evalRes: expAllEval, qty: s.orderQty },
        PROOFSHIFT_SAFE_BRIDGE: { evalRes: bridgeEval, qty: bridgeQty },
      };

      const feasibleEntries = (Object.keys(map) as PolicyName[])
        .map((name) => ({ name, ...map[name] }))
        .filter((e) => e.evalRes.feasible && e.evalRes.totalCost !== null);

      if (feasibleEntries.length === 0) {
        noFeasiblePlanScenarios += 1;
      }

      let minFeasibleCost: Decimal | null = null;
      let tiedWinnersCount = 0;
      if (feasibleEntries.length > 0) {
        const firstCost = feasibleEntries[0]?.evalRes.totalCost ?? null;
        if (firstCost !== null) {
          minFeasibleCost = feasibleEntries.reduce((min, e) => {
            const c = e.evalRes.totalCost;
            return c !== null && c.lt(min) ? c : min;
          }, firstCost);
          const minRef = minFeasibleCost;
          tiedWinnersCount = feasibleEntries.filter((e) => e.evalRes.totalCost?.eq(minRef)).length;
        }
      }

      for (const name of Object.keys(map) as PolicyName[]) {
        const entry = map[name];
        const st = stats[name];
        st.downtimes.push(entry.evalRes.downtimeHours);
        if (entry.evalRes.stockout) st.stockouts += 1;
        if (entry.evalRes.bufferViolated) st.bufferViolations += 1;
        if (entry.evalRes.unsafeRecommended) st.unsafeRecommendations += 1;
        st.expeditedPcts.push((entry.qty / s.orderQty) * 100);

        if (!entry.evalRes.feasible || entry.evalRes.totalCost === null || minFeasibleCost === null) {
          st.infeasible += 1;
        } else {
          st.feasibleCount += 1;
          const costNum = entry.evalRes.totalCost.toNumber();
          const bestNum = minFeasibleCost.toNumber();
          st.feasibleCosts.push(costNum);
          st.downtimeLosses.push(Math.round(entry.evalRes.downtimeHours * s.downtimeRate));
          st.regrets.push(costNum - bestNum);
          st.optGapsPct.push(bestNum > 0 ? ((costNum - bestNum) / bestNum) * 100 : 0);

          if (entry.evalRes.totalCost.eq(minFeasibleCost)) {
            if (tiedWinnersCount === 1) {
              st.strictWins += 1;
              if (feasibleEntries.length === 1) st.soleFeasibleWins += 1;
            } else {
              st.ties += 1;
            }
          } else {
            st.losses += 1;
            if (st.losingExamples.length < 2) {
              st.losingExamples.push({
                scenarioId: s.id,
                regime: s.regime,
                cost: costNum,
                bestFeasibleCost: bestNum,
              });
            }
          }
        }
      }

      if (bridgeEval.feasible && bridgeEval.totalCost && cheapestEval.feasible && cheapestEval.totalCost) {
        pairedBridgeVsCheapest.push(cheapestEval.totalCost.minus(bridgeEval.totalCost).toNumber());
      }
      if (bridgeEval.feasible && bridgeEval.totalCost && delayEval.feasible && delayEval.totalCost) {
        pairedBridgeVsDelay.push(delayEval.totalCost.minus(bridgeEval.totalCost).toNumber());
      }
      if (bridgeEval.feasible && bridgeEval.totalCost && expAllEval.feasible && expAllEval.totalCost) {
        pairedBridgeVsExpAll.push(expAllEval.totalCost.minus(bridgeEval.totalCost).toNumber());
      }
    }

    // Strict accounting invariants for every strategy
    for (const name of Object.keys(stats) as PolicyName[]) {
      const st = stats[name];
      expect(st.strictWins + st.ties + st.losses + st.infeasible).toBe(1000);
      expect(st.strictWins).toBeLessThanOrEqual(st.feasibleCount);
      expect(st.strictWins + st.ties).toBeLessThanOrEqual(st.feasibleCount);
    }
    expect(noFeasiblePlanScenarios).toBeLessThanOrEqual(stats.PROOFSHIFT_SAFE_BRIDGE.infeasible);

    const avg = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
    const pct = (arr: number[], p: number) => {
      if (arr.length === 0) return 0;
      const sorted = [...arr].sort((a, b) => a - b);
      return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;
    };

    const bridgeSummary = {
      comparableFeasibleCount: stats.PROOFSHIFT_SAFE_BRIDGE.feasibleCount,
      strictWins: stats.PROOFSHIFT_SAFE_BRIDGE.strictWins,
      soleFeasibleWins: stats.PROOFSHIFT_SAFE_BRIDGE.soleFeasibleWins,
      ties: stats.PROOFSHIFT_SAFE_BRIDGE.ties,
      losses: stats.PROOFSHIFT_SAFE_BRIDGE.losses,
      infeasible: stats.PROOFSHIFT_SAFE_BRIDGE.infeasible,
      noFeasiblePlanScenarios,
      meanCost: Math.round(avg(stats.PROOFSHIFT_SAFE_BRIDGE.feasibleCosts)),
      medianCost: Math.round(pct(stats.PROOFSHIFT_SAFE_BRIDGE.feasibleCosts, 0.5)),
      p95Cost: Math.round(pct(stats.PROOFSHIFT_SAFE_BRIDGE.feasibleCosts, 0.95)),
      bootstrapResamples: 10_000,
      comparableCheapestCount: pairedBridgeVsCheapest.length,
      meanSavingsVsCheapestPaired: Math.round(avg(pairedBridgeVsCheapest)),
      pairedSavingsVsCheapest95Ci: pairedBootstrapCi(pairedBridgeVsCheapest, 99121, 10_000),
      comparableDelayCount: pairedBridgeVsDelay.length,
      meanSavingsVsDelayPaired: Math.round(avg(pairedBridgeVsDelay)),
      medianSavingsVsDelayPaired: Math.round(pct(pairedBridgeVsDelay, 0.5)),
      pairedSavingsVsDelay95Ci: pairedBootstrapCi(pairedBridgeVsDelay, 99123, 10_000),
      comparableExpAllCount: pairedBridgeVsExpAll.length,
      meanSavingsVsExpAllPaired: Math.round(avg(pairedBridgeVsExpAll)),
      pairedSavingsVsExpAll95Ci: pairedBootstrapCi(pairedBridgeVsExpAll, 99125, 10_000),
      meanDowntimeHours: Number(avg(stats.PROOFSHIFT_SAFE_BRIDGE.downtimes).toFixed(2)),
      feasibleRate: Number((stats.PROOFSHIFT_SAFE_BRIDGE.feasibleCount / 1000).toFixed(4)),
      solverMedianMs: Number(pct(latenciesMs, 0.5).toFixed(4)),
      solverP95Ms: Number(pct(latenciesMs, 0.95).toFixed(4)),
    };

    fs.mkdirSync(path.resolve(process.cwd(), "artifacts"), { recursive: true });
    fs.writeFileSync(
      path.resolve(process.cwd(), "artifacts/strategy-benchmark.json"),
      JSON.stringify(
        {
          seed: 20261222,
          totalScenarios: 1000,
          noFeasiblePlanScenarios,
          regimes: Object.fromEntries(REGIME_COUNTS),
          policies: Object.fromEntries(
            (Object.keys(stats) as PolicyName[]).map((k) => [
              k,
              {
                feasibleCount: stats[k].feasibleCount,
                strictWins: stats[k].strictWins,
                soleFeasibleWins: stats[k].soleFeasibleWins,
                ties: stats[k].ties,
                losses: stats[k].losses,
                infeasible: stats[k].infeasible,
                meanCostFeasible: Math.round(avg(stats[k].feasibleCosts)),
                medianCostFeasible: Math.round(pct(stats[k].feasibleCosts, 0.5)),
                p95TotalCostFeasibleInr: Math.round(pct(stats[k].feasibleCosts, 0.95)),
                p95DowntimeLossFeasibleInr: Math.round(pct(stats[k].downtimeLosses, 0.95)),
                meanRegretInr: Math.round(avg(stats[k].regrets)),
                p95RegretFeasibleInr: Math.round(pct(stats[k].regrets, 0.95)),
                meanOptimalityGapPct: Number(avg(stats[k].optGapsPct).toFixed(2)),
                meanDowntimeHours: Number(avg(stats[k].downtimes).toFixed(2)),
                stockoutRate: Number((stats[k].stockouts / 1000).toFixed(4)),
                bufferViolationRate: Number((stats[k].bufferViolations / 1000).toFixed(4)),
                unsafeRecommendationRate: Number((stats[k].unsafeRecommendations / 1000).toFixed(4)),
                feasibleRate: Number((stats[k].feasibleCount / 1000).toFixed(4)),
                meanExpeditedPct: Number(avg(stats[k].expeditedPcts).toFixed(2)),
                losingExamples: stats[k].losingExamples,
              },
            ])
          ),
          bridgeSummary,
        },
        null,
        2
      )
    );

    expect(bridgeSummary.meanSavingsVsDelayPaired).toBeGreaterThan(0);
    expect(bridgeSummary.meanDowntimeHours).toBeLessThan(avg(stats.ACCEPT_DELAY.downtimes));
    expect(stats.CHEAPEST_QUOTED.strictWins).toBeGreaterThan(0);
  });
});
