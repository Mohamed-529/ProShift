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
      expect(s.noStockoutProbability).toBeGreaterThanOrEqual(0);
      expect(s.noStockoutProbability).toBeLessThanOrEqual(1);
      expect(s.onTimeDeliveryProbability).toBeGreaterThanOrEqual(0);
      expect(s.onTimeDeliveryProbability).toBeLessThanOrEqual(1);
      expect(s.noStockoutProbability + s.stockoutProbability).toBeCloseTo(1, 4);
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

  it("separates On-Time Delivery, No-Stockout, and Stockout probabilities across all leg and deadline regimes", () => {
    // 1. MANDATORY FIXTURE: Promised 96h, Actual 110h, Runway 120h -> On-time=false, Stockout=false, No-stockout=true
    const delayedNoStockout = runMonteCarloSensitivity({
      ...BASE_MC,
      runs: 100,
      availableInventoryUnits: 5000,
      dailyConsumptionUnits: 1000, // 120h runway
      baseStandardArrivalHours: 96,
      standardDeadlineHours: 96,
      lateProbability: 1,
      meanLateDelayHours: 14, // 96 + 14 = 110h actual
      delayCv: 0,
      capeShockProbability: 0,
      consumptionCv: 0,
      freightCv: 0,
    });
    const d0 = Object.fromEntries(delayedNoStockout.strategies.map((s) => [s.strategy, s]));
    expect(d0["ACCEPT_DELAY"]?.onTimeDeliveryProbability).toBe(0);
    expect(d0["ACCEPT_DELAY"]?.stockoutProbability).toBe(0);
    expect(d0["ACCEPT_DELAY"]?.noStockoutProbability).toBe(1);
    // Full expedition unused standard leg (100h <= 100h emergency deadline) -> On-time=1
    expect(d0["EXPEDITE_ALL"]?.onTimeDeliveryProbability).toBe(1);
    expect(d0["EXPEDITE_ALL"]?.noStockoutProbability).toBe(1);

    // 2. On-time delivery (130h <= 130h) but stockout (120h runway < 130h)
    const onTimeButStockout = runMonteCarloSensitivity({
      ...BASE_MC,
      runs: 50,
      baseStandardArrivalHours: 130,
      standardDeadlineHours: 130,
      lateProbability: 0,
      capeShockProbability: 0,
      consumptionCv: 0,
      freightCv: 0,
    });
    const d1 = Object.fromEntries(onTimeButStockout.strategies.map((s) => [s.strategy, s]));
    expect(d1["ACCEPT_DELAY"]?.onTimeDeliveryProbability).toBe(1);
    expect(d1["ACCEPT_DELAY"]?.stockoutProbability).toBe(1);
    expect(d1["ACCEPT_DELAY"]?.noStockoutProbability).toBe(0);

    // 3. Split shipment with one late emergency leg (emergency late, standard on time)
    const splitLateEmg = runMonteCarloSensitivity({
      ...BASE_MC,
      runs: 50,
      baseStandardArrivalHours: 172,
      standardDeadlineHours: 172,
      baseEmergencyArrivalHours: 100,
      emergencyDeadlineHours: 100,
      emergencyLateProbability: 1,
      meanEmergencyLateDelayHours: 5, // 105h > 100h
      lateProbability: 0,
      capeShockProbability: 0,
      consumptionCv: 0,
      freightCv: 0,
    });
    const d2 = Object.fromEntries(splitLateEmg.strategies.map((s) => [s.strategy, s]));
    // ACCEPT_DELAY has q=0 (unused emergency leg) -> standard leg 172<=172 -> On-time=1
    expect(d2["ACCEPT_DELAY"]?.onTimeDeliveryProbability).toBe(1);
    // MINIMUM_SAFE_BRIDGE has both legs -> emergency 105>100 -> On-time=0, yet no stockout (105<=120)
    expect(d2["MINIMUM_SAFE_BRIDGE"]?.onTimeDeliveryProbability).toBe(0);
    expect(d2["MINIMUM_SAFE_BRIDGE"]?.noStockoutProbability).toBe(1);
    expect(d2["MINIMUM_SAFE_BRIDGE"]?.stockoutProbability).toBe(0);

    // 4. Exact deadline equality (110h === 110h) -> On-time=true
    const exactDeadline = runMonteCarloSensitivity({
      ...BASE_MC,
      runs: 25,
      baseStandardArrivalHours: 110,
      standardDeadlineHours: 110,
      lateProbability: 0,
      capeShockProbability: 0,
      consumptionCv: 0,
      freightCv: 0,
    });
    const d3 = Object.fromEntries(exactDeadline.strategies.map((s) => [s.strategy, s]));
    expect(d3["ACCEPT_DELAY"]?.onTimeDeliveryProbability).toBe(1);
    expect(d3["ACCEPT_DELAY"]?.noStockoutProbability).toBe(1);
  });
});
