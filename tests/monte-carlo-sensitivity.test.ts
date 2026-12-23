import { describe, expect, it } from "vitest";
import { runMonteCarloSensitivity, type MonteCarloConfig } from "../src/domain/monte-carlo.js";

const BASE_MC: MonteCarloConfig = {
  runs: 10_000,
  seed: 20261222,
  availableInventoryUnits: 5000,
  dailyConsumptionUnits: 1000,
  orderQuantityUnits: 5000,
  baseStandardArrivalHours: 172,
  baseEmergencyArrivalHours: 100,
  safetyBufferHours: 4,
  baseUnitPriceInr: 650,
  baseExpeditePremiumPerUnitInr: 100,
  fixedExpediteCostInr: 0,
  downtimeCostPerHourInr: 50_000,
  minimumSafeBridgeUnits: 2334,
  customExpediteUnits: 2400,
  confirmedCapacityUnits: 5000,
  lateProbability: 0.374,
  meanLateDelayHours: 127.44, // 5.31d Sea-Intelligence June 2026 illustrative anchor
  delayCv: 0.5,
  capeShockProbability: 0.05,
  scfiMultiplier: 1.0,
  rankCorrelationRho: 0.35,
  consumptionCv: 0.05,
  freightCv: 0.1,
};

describe("10,000-Run Monte Carlo Sensitivity Engine", () => {
  it("matches deterministic Decimal baseline exactly under zero-variance inputs", () => {
    const det = runMonteCarloSensitivity({
      ...BASE_MC,
      runs: 100,
      lateProbability: 0,
      capeShockProbability: 0,
      consumptionCv: 0,
      freightCv: 0,
    });
    const byName = Object.fromEntries(det.strategies.map((s) => [s.strategy, s]));
    expect(byName["ACCEPT_DELAY"]?.expectedCostInr).toBe(5_850_000);
    expect(byName["EXPEDITE_ALL"]?.expectedCostInr).toBe(3_750_000);
    expect(byName["MINIMUM_SAFE_BRIDGE"]?.expectedCostInr).toBe(3_483_400);
    expect(byName["CUSTOM_QUANTITY"]?.expectedCostInr).toBe(3_490_000);
  });

  it("is reproducible by seed, satisfies probability/quantile invariants across 10,000 runs, and reports convergence", () => {
    const r1 = runMonteCarloSensitivity(BASE_MC);
    const r2 = runMonteCarloSensitivity(BASE_MC);
    expect(r1.strategies).toEqual(r2.strategies);
    expect(r1.runs).toBe(10_000);

    for (const s of r1.strategies) {
      expect(s.cvar95CostInr).toBeGreaterThanOrEqual(s.p95CostInr);
      expect(s.p95CostInr).toBeGreaterThanOrEqual(s.p50CostInr);
      expect(s.stockoutProbability).toBeGreaterThanOrEqual(0);
      expect(s.stockoutProbability).toBeLessThanOrEqual(1);
      expect(s.onTimeProbability + s.stockoutProbability).toBeCloseTo(1, 4);
      expect(s.convergence.map((c) => c.runs)).toEqual([1000, 5000, 10000]);
    }

    // Monotonicity: higher SCFI freight multiplier raises EXPEDITE_ALL expected cost
    const highScfi = runMonteCarloSensitivity({ ...BASE_MC, runs: 2000, scfiMultiplier: 2.27 });
    const baseScfi = runMonteCarloSensitivity({ ...BASE_MC, runs: 2000, scfiMultiplier: 1.0 });
    const expHigh = highScfi.strategies.find((s) => s.strategy === "EXPEDITE_ALL");
    const expBase = baseScfi.strategies.find((s) => s.strategy === "EXPEDITE_ALL");
    expect(expHigh).toBeDefined();
    expect(expBase).toBeDefined();
    expect(expHigh?.expectedCostInr ?? 0).toBeGreaterThan(expBase?.expectedCostInr ?? 0);
  });

  it("supports cancellation and progress callbacks cleanly, plus Cape shock & capacity limits", () => {
    const progressMarks: number[] = [];
    const shockRun = runMonteCarloSensitivity(
      {
        ...BASE_MC,
        runs: 2000,
        capeShockProbability: 1.0,
        fixedExpediteCostInr: 5000,
        confirmedCapacityUnits: 2000,
        baseEmergencyArrivalHours: 130,
      },
      (done) => { progressMarks.push(done); }
    );
    expect(progressMarks).toEqual([2000]);
    const bridge = shockRun.strategies.find((s) => s.strategy === "MINIMUM_SAFE_BRIDGE");
    expect(bridge?.feasibleRate).toBe(0);

    // Single-run boundary (runs = 1)
    const singleRun = runMonteCarloSensitivity({ ...BASE_MC, runs: 1 });
    expect(singleRun.runs).toBe(1);
    expect(singleRun.strategies[0]?.convergence).toEqual([]);

    let calls = 0;
    expect(() =>
      runMonteCarloSensitivity(BASE_MC, undefined, () => {
        calls += 1;
        return calls > 5;
      })
    ).toThrow("MONTE_CARLO_CANCELLED");
  });
});
