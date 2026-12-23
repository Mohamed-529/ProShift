import fs from "node:fs";
import path from "node:path";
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
  expeditePremium: number;
  fixedExpediteCost: number;
  downtimeRate: number;
  confirmedCapacity: number;
  certValid: boolean;
}

function independentEvaluatePolicyCost(
  s: ScenarioInput,
  expeditedUnits: number
): {
  feasible: boolean;
  totalCost: number;
  downtimeHours: number;
  bufferViolated: boolean;
  stockout: boolean;
} {
  if (!s.certValid || expeditedUnits > s.confirmedCapacity || expeditedUnits < 0 || expeditedUnits > s.orderQty) {
    // Infeasible or uncertified policy cannot be executed safely -> assign full delay/unverified penalty
    const hourlyBurn = s.dailyConsumption / 24;
    const runway = hourlyBurn > 0 ? s.availableInventory / hourlyBurn : 99999;
    const downtime = Math.max(0, s.revisedArrivalHours - runway);
    const proc = s.orderQty * s.unitPrice;
    return {
      feasible: false,
      totalCost: proc + downtime * s.downtimeRate,
      downtimeHours: downtime,
      bufferViolated: downtime > 0 || s.revisedArrivalHours > runway - s.safetyBufferHours,
      stockout: downtime > 0,
    };
  }

  const hourlyBurn = s.dailyConsumption / 24;
  const runway = hourlyBurn > 0 ? s.availableInventory / hourlyBurn : 99999;
  const balanceUnits = s.orderQty - expeditedUnits;
  const initialGap = expeditedUnits > 0 ? Math.max(0, s.emergencyArrivalHours - runway) : Math.max(0, s.revisedArrivalHours - runway);
  const covAfterBridge = runway + (hourlyBurn > 0 ? expeditedUnits / hourlyBurn : 0);
  const balanceGap = balanceUnits > 0 ? Math.max(0, s.revisedArrivalHours - covAfterBridge) : 0;
  const downtime = initialGap + balanceGap;
  const bufferViolated =
    balanceUnits > 0
      ? covAfterBridge < s.revisedArrivalHours + s.safetyBufferHours
      : runway < s.emergencyArrivalHours + s.safetyBufferHours;
  const proc = s.orderQty * s.unitPrice;
  const freight = expeditedUnits * s.expeditePremium + (expeditedUnits > 0 ? s.fixedExpediteCost : 0);
  const totalCost = proc + freight + downtime * s.downtimeRate;
  return {
    feasible: true,
    totalCost,
    downtimeHours: downtime,
    bufferViolated,
    stockout: downtime > 0,
  };
}

describe("IMP-2 — Fair 1,000-Scenario Multi-Regime Strategy Benchmark", () => {
  it("verifies controlled baseline and evaluates 1,000 frozen seeded scenarios across 13 regimes", () => {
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
    if (!delayStrat || !expStrat || !bridgeStrat) {
      throw new Error("Expected baseline strategies missing");
    }
    expect(delayStrat.totalOperationalCost.toNumber()).toBe(5_850_000);
    expect(expStrat.totalOperationalCost.toNumber()).toBe(3_750_000);
    expect(bridgeStrat.totalOperationalCost.toNumber()).toBe(3_483_400);
    expect(bridgeStrat.projectedSavingsVsDelay.toNumber()).toBe(2_366_600);
    expect(expStrat.totalOperationalCost.minus(bridgeStrat.totalOperationalCost).toNumber()).toBe(266_600);
    expect(delayStrat.residualDowntimeHours.minus(bridgeStrat.residualDowntimeHours).toNumber()).toBe(52);

    const rng = mulberry32(20261222);
    const scenarios: ScenarioInput[] = [];
    let idx = 0;
    for (const [regime, count] of REGIME_COUNTS) {
      for (let i = 0; i < count; i += 1) {
        idx += 1;
        const orderQty = 3000 + Math.floor(rng() * 4000);
        const dailyConsumption = regime === "VARYING_BURN_RATE" ? 600 + Math.floor(rng() * 1200) : 900 + Math.floor(rng() * 300);
        const availableInventory =
          regime === "INVENTORY_SHORTAGE"
            ? 1500 + Math.floor(rng() * 1500)
            : 4000 + Math.floor(rng() * 2500);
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
          expeditePremium,
          fixedExpediteCost,
          downtimeRate,
          confirmedCapacity,
          certValid,
        });
      }
    }
    expect(scenarios.length).toBe(1000);

    type PolicyName = "CHEAPEST_QUOTED" | "ACCEPT_DELAY" | "EXPEDITE_ALL" | "PROOFSHIFT_SAFE_BRIDGE";
    const stats: Record<
      PolicyName,
      {
        costs: number[];
        downtimes: number[];
        feasibleCount: number;
        stockouts: number;
        bufferViolations: number;
        expeditedPcts: number[];
        wins: number;
      }
    > = {
      CHEAPEST_QUOTED: { costs: [], downtimes: [], feasibleCount: 0, stockouts: 0, bufferViolations: 0, expeditedPcts: [], wins: 0 },
      ACCEPT_DELAY: { costs: [], downtimes: [], feasibleCount: 0, stockouts: 0, bufferViolations: 0, expeditedPcts: [], wins: 0 },
      EXPEDITE_ALL: { costs: [], downtimes: [], feasibleCount: 0, stockouts: 0, bufferViolations: 0, expeditedPcts: [], wins: 0 },
      PROOFSHIFT_SAFE_BRIDGE: { costs: [], downtimes: [], feasibleCount: 0, stockouts: 0, bufferViolations: 0, expeditedPcts: [], wins: 0 },
    };

    const latenciesMs: number[] = [];
    const savingsVsDelay: number[] = [];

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

      const bridgeQty =
        !s.certValid
          ? 0
          : Math.min(s.confirmedCapacity, plan.minimumSafeBridgeUnits);
      const delayEval = independentEvaluatePolicyCost(s, 0);
      const cheapestEval = independentEvaluatePolicyCost(
        { ...s, unitPrice: s.cheapestQuotedPrice, certValid: false },
        0
      );
      const expAllEval = independentEvaluatePolicyCost(s, s.orderQty);
      const bridgeEval = independentEvaluatePolicyCost(s, bridgeQty);

      const map: Record<PolicyName, { evalRes: ReturnType<typeof independentEvaluatePolicyCost>; qty: number }> = {
        CHEAPEST_QUOTED: { evalRes: cheapestEval, qty: 0 },
        ACCEPT_DELAY: { evalRes: delayEval, qty: 0 },
        EXPEDITE_ALL: { evalRes: expAllEval, qty: s.orderQty },
        PROOFSHIFT_SAFE_BRIDGE: { evalRes: bridgeEval, qty: bridgeQty },
      };

      const minCost = Math.min(
        delayEval.totalCost,
        expAllEval.totalCost,
        bridgeEval.totalCost
      );
      for (const name of Object.keys(map) as PolicyName[]) {
        const entry = map[name];
        stats[name].costs.push(entry.evalRes.totalCost);
        stats[name].downtimes.push(entry.evalRes.downtimeHours);
        if (entry.evalRes.feasible) stats[name].feasibleCount += 1;
        if (entry.evalRes.stockout) stats[name].stockouts += 1;
        if (entry.evalRes.bufferViolated) stats[name].bufferViolations += 1;
        stats[name].expeditedPcts.push((entry.qty / s.orderQty) * 100);
        if (name !== "CHEAPEST_QUOTED" && Math.abs(entry.evalRes.totalCost - minCost) < 1e-6) {
          stats[name].wins += 1;
        }
      }
      savingsVsDelay.push(delayEval.totalCost - bridgeEval.totalCost);
    }

    const avg = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length;
    const pct = (arr: number[], p: number) => {
      const sorted = [...arr].sort((a, b) => a - b);
      return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;
    };

    const bridgeSummary = {
      meanCost: Math.round(avg(stats.PROOFSHIFT_SAFE_BRIDGE.costs)),
      medianCost: Math.round(pct(stats.PROOFSHIFT_SAFE_BRIDGE.costs, 0.5)),
      p95Cost: Math.round(pct(stats.PROOFSHIFT_SAFE_BRIDGE.costs, 0.95)),
      meanSavingsVsDelay: Math.round(avg(savingsVsDelay)),
      meanDowntimeHours: Number(avg(stats.PROOFSHIFT_SAFE_BRIDGE.downtimes).toFixed(2)),
      feasibleRate: Number((stats.PROOFSHIFT_SAFE_BRIDGE.feasibleCount / 1000).toFixed(4)),
      wins: stats.PROOFSHIFT_SAFE_BRIDGE.wins,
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
          regimes: Object.fromEntries(REGIME_COUNTS),
          policies: Object.fromEntries(
            (Object.keys(stats) as PolicyName[]).map((k) => [
              k,
              {
                meanCost: Math.round(avg(stats[k].costs)),
                medianCost: Math.round(pct(stats[k].costs, 0.5)),
                p95Cost: Math.round(pct(stats[k].costs, 0.95)),
                meanDowntimeHours: Number(avg(stats[k].downtimes).toFixed(2)),
                stockoutRate: Number((stats[k].stockouts / 1000).toFixed(4)),
                bufferViolationRate: Number((stats[k].bufferViolations / 1000).toFixed(4)),
                feasibleRate: Number((stats[k].feasibleCount / 1000).toFixed(4)),
                meanExpeditedPct: Number(avg(stats[k].expeditedPcts).toFixed(2)),
                wins: stats[k].wins,
              },
            ])
          ),
          bridgeSummary,
        },
        null,
        2
      )
    );

    expect(bridgeSummary.meanSavingsVsDelay).toBeGreaterThan(0);
    expect(bridgeSummary.meanDowntimeHours).toBeLessThan(avg(stats.ACCEPT_DELAY.downtimes));
  });
});
