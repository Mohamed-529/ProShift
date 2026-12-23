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

    // 5. Negative assertion: naive 1 - stockout equivalence fails on delayed-without-stockout
    expect(d0["ACCEPT_DELAY"]?.onTimeDeliveryProbability).not.toBe(
      Number((1 - (d0["ACCEPT_DELAY"]?.stockoutProbability ?? 0)).toFixed(4))
    );
  });

  it("matches an independent reference Monte Carlo evaluator across all 4 strategies (P50, P95, CVaR95, probabilities, feasibility)", () => {
    const cfg: MonteCarloConfig = {
      ...BASE_MC,
      runs: 1000,
      seed: 424242,
      confirmedCapacityUnits: 2350, // MINIMUM_SAFE_BRIDGE (2334) feasible; CUSTOM_QUANTITY (2400) & EXPEDITE_ALL (5000) infeasible
      lateProbability: 0.5,
      capeShockProbability: 0.1,
      consumptionCv: 0,
      freightCv: 0,
      delayCv: 0,
    };
    const res = runMonteCarloSensitivity(cfg);

    // Independent reference calculation (separate Mulberry32 & quantile logic)
    let a = cfg.seed >>> 0;
    const nextRng = () => {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const stratList = [
      { name: "ACCEPT_DELAY", q: 0 },
      { name: "EXPEDITE_ALL", q: cfg.orderQuantityUnits },
      { name: "MINIMUM_SAFE_BRIDGE", q: cfg.minimumSafeBridgeUnits },
      { name: "CUSTOM_QUANTITY", q: cfg.customExpediteUnits },
    ] as const;
    const refCosts: Record<string, number[]> = { ACCEPT_DELAY: [], EXPEDITE_ALL: [], MINIMUM_SAFE_BRIDGE: [], CUSTOM_QUANTITY: [] };
    const refStockout: Record<string, number> = { ACCEPT_DELAY: 0, EXPEDITE_ALL: 0, MINIMUM_SAFE_BRIDGE: 0, CUSTOM_QUANTITY: 0 };
    const refOnTime: Record<string, number> = { ACCEPT_DELAY: 0, EXPEDITE_ALL: 0, MINIMUM_SAFE_BRIDGE: 0, CUSTOM_QUANTITY: 0 };

    for (let i = 0; i < cfg.runs; i += 1) {
      // Consume exact box-muller + uniform sequence
      for (let k = 0; k < 4; k += 1) nextRng();
      const uLate = nextRng();
      const uCape = nextRng();
      const uCapeDur = nextRng();
      nextRng();
      let extra = 0;
      if (uLate < cfg.lateProbability) extra += cfg.meanLateDelayHours;
      if (uCape < cfg.capeShockProbability) extra += (20 + 8 * uCapeDur) * 24;

      const burn = cfg.dailyConsumptionUnits / 24;
      const runway = cfg.availableInventoryUnits / burn;
      const stdArr = cfg.baseStandardArrivalHours + extra;
      const emgArr = cfg.baseEmergencyArrivalHours;

      for (const st of stratList) {
        const bal = cfg.orderQuantityUnits - st.q;
        const initGap = st.q > 0 ? Math.max(0, emgArr - runway) : Math.max(0, stdArr - runway);
        const covAfter = runway + st.q / burn;
        const balGap = st.q > 0 && bal > 0 ? Math.max(0, stdArr - covAfter) : 0;
        const dt = initGap + balGap;
        const cost = cfg.orderQuantityUnits * cfg.baseUnitPriceInr + st.q * cfg.baseExpeditePremiumPerUnitInr + dt * cfg.downtimeCostPerHourInr;
        refCosts[st.name]?.push(cost);
        if (dt > 0) refStockout[st.name] = (refStockout[st.name] ?? 0) + 1;
        const onTime = (bal === 0 || stdArr <= cfg.baseStandardArrivalHours) && (st.q === 0 || emgArr <= cfg.baseEmergencyArrivalHours);
        if (onTime) refOnTime[st.name] = (refOnTime[st.name] ?? 0) + 1;
      }
    }

    for (const s of res.strategies) {
      const sorted = [...(refCosts[s.strategy] ?? [])].sort((x, y) => x - y);
      const mean = sorted.reduce((acc, v) => acc + v, 0) / cfg.runs;
      const p50 = sorted[Math.floor(cfg.runs * 0.5)] ?? 0;
      const p95Idx = Math.floor(cfg.runs * 0.95);
      const p95 = sorted[p95Idx] ?? 0;
      const cvar95 = sorted.slice(p95Idx).reduce((acc, v) => acc + v, 0) / (cfg.runs - p95Idx);
      expect(s.expectedCostInr).toBe(Math.round(mean));
      expect(s.p50CostInr).toBe(Math.round(p50));
      expect(s.p95CostInr).toBe(Math.round(p95));
      expect(s.cvar95CostInr).toBe(Math.round(cvar95));
      expect(s.stockoutProbability).toBe(Number(((refStockout[s.strategy] ?? 0) / cfg.runs).toFixed(4)));
      expect(s.noStockoutProbability).toBe(Number((1 - s.stockoutProbability).toFixed(4)));
      expect(s.onTimeDeliveryProbability).toBe(Number(((refOnTime[s.strategy] ?? 0) / cfg.runs).toFixed(4)));
      expect(s.feasibleRate).toBe(s.fixedExpeditedUnits <= cfg.confirmedCapacityUnits ? 1 : 0);
    }
  });
});
