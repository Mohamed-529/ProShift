export interface MonteCarloConfig {
  readonly runs: number; // e.g. 10_000
  readonly seed: number;
  readonly availableInventoryUnits: number;
  readonly dailyConsumptionUnits: number;
  readonly orderQuantityUnits: number;
  readonly baseStandardArrivalHours: number;
  readonly baseEmergencyArrivalHours: number;
  readonly standardDeadlineHours?: number | undefined;
  readonly emergencyDeadlineHours?: number | undefined;
  readonly emergencyLateProbability?: number | undefined;
  readonly meanEmergencyLateDelayHours?: number | undefined;
  readonly safetyBufferHours: number;
  readonly baseUnitPriceInr: number;
  readonly baseExpeditePremiumPerUnitInr: number;
  readonly fixedExpediteCostInr: number;
  readonly downtimeCostPerHourInr: number;
  readonly minimumSafeBridgeUnits: number;
  readonly customExpediteUnits: number;
  readonly confirmedCapacityUnits: number;
  // User-adjustable stress assumptions (illustrative)
  readonly lateProbability: number; // e.g. 0.374 (1 - 0.626 Sea-Intelligence June 2026)
  readonly meanLateDelayHours: number; // e.g. 5.31 * 24 = 127.44h or calibrated corridor delay
  readonly delayCv: 0 | 0.3 | 0.5 | 0.8;
  readonly capeShockProbability: number; // e.g. 0..0.25 (+20..28d shock)
  readonly scfiMultiplier: 1.0 | 1.38 | 2.27;
  readonly rankCorrelationRho: 0.0 | 0.35 | 0.7;
  readonly consumptionCv: number; // e.g. 0.05
  readonly freightCv: number; // e.g. 0.1
}

export interface MonteCarloStrategyStats {
  readonly strategy: "ACCEPT_DELAY" | "EXPEDITE_ALL" | "MINIMUM_SAFE_BRIDGE" | "CUSTOM_QUANTITY";
  readonly fixedExpeditedUnits: number;
  readonly expectedCostInr: number;
  readonly p50CostInr: number;
  readonly p95CostInr: number;
  readonly cvar95CostInr: number;
  readonly ci95HalfWidthInr: number;
  readonly expectedDowntimeHours: number;
  readonly expectedExpeditedSpendInr: number;
  readonly stockoutProbability: number;
  readonly noStockoutProbability: number;
  readonly onTimeDeliveryProbability: number;
  readonly bufferViolationProbability: number;
  readonly feasibleRate: number;
  readonly convergence: ReadonlyArray<{
    readonly runs: number;
    readonly expectedCostInr: number;
    readonly p95CostInr: number;
  }>;
}

export interface MonteCarloResult {
  readonly runs: number;
  readonly seed: number;
  readonly durationMs: number;
  readonly label: "User-Adjustable Stress Assumptions — Illustrative Sensitivity Simulation";
  readonly strategies: readonly MonteCarloStrategyStats[];
}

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

function boxMullerPair(rng: () => number): [number, number] {
  const u1 = Math.max(1e-12, rng());
  const u2 = rng();
  const r = Math.sqrt(-2 * Math.log(u1));
  const theta = 2 * Math.PI * u2;
  return [r * Math.cos(theta), r * Math.sin(theta)];
}

export function runMonteCarloSensitivity(
  cfg: MonteCarloConfig,
  onProgress?: (completed: number, total: number) => void,
  shouldCancel?: () => boolean
): MonteCarloResult {
  const t0 = performance.now();
  const runs = Math.max(1, Math.min(50_000, Math.floor(cfg.runs)));
  const rng = mulberry32(cfg.seed);

  const strategyDefs: ReadonlyArray<{
    name: MonteCarloStrategyStats["strategy"];
    units: number;
  }> = [
    { name: "ACCEPT_DELAY", units: 0 },
    { name: "EXPEDITE_ALL", units: cfg.orderQuantityUnits },
    { name: "MINIMUM_SAFE_BRIDGE", units: cfg.minimumSafeBridgeUnits },
    { name: "CUSTOM_QUANTITY", units: Math.max(0, Math.min(cfg.orderQuantityUnits, cfg.customExpediteUnits)) },
  ];

  const costArrays: Record<MonteCarloStrategyStats["strategy"], Float64Array> = {
    ACCEPT_DELAY: new Float64Array(runs),
    EXPEDITE_ALL: new Float64Array(runs),
    MINIMUM_SAFE_BRIDGE: new Float64Array(runs),
    CUSTOM_QUANTITY: new Float64Array(runs),
  };
  const downtimeSums: Record<MonteCarloStrategyStats["strategy"], number> = {
    ACCEPT_DELAY: 0,
    EXPEDITE_ALL: 0,
    MINIMUM_SAFE_BRIDGE: 0,
    CUSTOM_QUANTITY: 0,
  };
  const expSpendSums: Record<MonteCarloStrategyStats["strategy"], number> = {
    ACCEPT_DELAY: 0,
    EXPEDITE_ALL: 0,
    MINIMUM_SAFE_BRIDGE: 0,
    CUSTOM_QUANTITY: 0,
  };
  const stockoutCounts: Record<MonteCarloStrategyStats["strategy"], number> = {
    ACCEPT_DELAY: 0,
    EXPEDITE_ALL: 0,
    MINIMUM_SAFE_BRIDGE: 0,
    CUSTOM_QUANTITY: 0,
  };
  const noStockoutCounts: Record<MonteCarloStrategyStats["strategy"], number> = {
    ACCEPT_DELAY: 0,
    EXPEDITE_ALL: 0,
    MINIMUM_SAFE_BRIDGE: 0,
    CUSTOM_QUANTITY: 0,
  };
  const onTimeCounts: Record<MonteCarloStrategyStats["strategy"], number> = {
    ACCEPT_DELAY: 0,
    EXPEDITE_ALL: 0,
    MINIMUM_SAFE_BRIDGE: 0,
    CUSTOM_QUANTITY: 0,
  };
  const bufferViolCounts: Record<MonteCarloStrategyStats["strategy"], number> = {
    ACCEPT_DELAY: 0,
    EXPEDITE_ALL: 0,
    MINIMUM_SAFE_BRIDGE: 0,
    CUSTOM_QUANTITY: 0,
  };
  const feasibleCounts: Record<MonteCarloStrategyStats["strategy"], number> = {
    ACCEPT_DELAY: 0,
    EXPEDITE_ALL: 0,
    MINIMUM_SAFE_BRIDGE: 0,
    CUSTOM_QUANTITY: 0,
  };

  const sigma2Delay = Math.log(1 + cfg.delayCv * cfg.delayCv);
  const sigmaDelay = Math.sqrt(sigma2Delay);
  const muDelay = cfg.meanLateDelayHours > 0 ? Math.log(cfg.meanLateDelayHours) - sigma2Delay / 2 : 0;

  const sigma2Burn = Math.log(1 + cfg.consumptionCv * cfg.consumptionCv);
  const sigmaBurn = Math.sqrt(sigma2Burn);
  const muBurn = -sigma2Burn / 2;

  const sigma2Freight = Math.log(1 + cfg.freightCv * cfg.freightCv);
  const sigmaFreight = Math.sqrt(sigma2Freight);
  const muFreight = -sigma2Freight / 2;

  const rho = cfg.rankCorrelationRho;
  const sqrtOneMinusRho2 = Math.sqrt(Math.max(0, 1 - rho * rho));
  const baseProc = cfg.orderQuantityUnits * cfg.baseUnitPriceInr;

  const checkpoints = [1000, 5000, 10000].filter((c) => c <= runs);
  const convRecords: Record<
    MonteCarloStrategyStats["strategy"],
    Array<{ runs: number; expectedCostInr: number; p95CostInr: number }>
  > = {
    ACCEPT_DELAY: [],
    EXPEDITE_ALL: [],
    MINIMUM_SAFE_BRIDGE: [],
    CUSTOM_QUANTITY: [],
  };

  for (let i = 0; i < runs; i += 1) {
    if (shouldCancel?.()) {
      throw new Error("MONTE_CARLO_CANCELLED");
    }
    const [z1, z2] = boxMullerPair(rng);
    const [z3] = boxMullerPair(rng);
    const zBurn = rho * z1 + sqrtOneMinusRho2 * z2;
    const zFreight = rho * z1 + sqrtOneMinusRho2 * z3;

    const uLate = rng();
    const uCape = rng();
    const uCapeDur = rng();
    const uEmgLate = rng();

    let extraDelayHours = 0;
    if (uLate < cfg.lateProbability && cfg.meanLateDelayHours > 0) {
      extraDelayHours += Math.exp(muDelay + sigmaDelay * z1);
    }
    if (uCape < cfg.capeShockProbability) {
      extraDelayHours += (20 + 8 * uCapeDur) * 24; // +20..28 days
    }

    let extraEmgDelayHours = 0;
    if ((cfg.emergencyLateProbability ?? 0) > 0 && uEmgLate < (cfg.emergencyLateProbability ?? 0)) {
      extraEmgDelayHours += cfg.meanEmergencyLateDelayHours ?? 0;
    }

    const burnMult = cfg.consumptionCv > 0 ? Math.exp(muBurn + sigmaBurn * zBurn) : 1;
    const dailyBurn = Math.max(1e-6, cfg.dailyConsumptionUnits * burnMult);
    const hourlyBurn = dailyBurn / 24;
    const runway = cfg.availableInventoryUnits / hourlyBurn;

    const freightMult = cfg.freightCv > 0 ? Math.exp(muFreight + sigmaFreight * zFreight) : 1;
    const effPremium = cfg.baseExpeditePremiumPerUnitInr * cfg.scfiMultiplier * freightMult;
    const stdArrival = cfg.baseStandardArrivalHours + extraDelayHours;
    const emgArrival = cfg.baseEmergencyArrivalHours + extraEmgDelayHours;
    const stdDeadline = cfg.standardDeadlineHours ?? cfg.baseStandardArrivalHours;
    const emgDeadline = cfg.emergencyDeadlineHours ?? cfg.baseEmergencyArrivalHours;

    for (const st of strategyDefs) {
      const q = st.units;
      const feasible = q <= cfg.confirmedCapacityUnits;
      const bal = cfg.orderQuantityUnits - q;
      const initGap = q > 0 ? Math.max(0, emgArrival - runway) : Math.max(0, stdArrival - runway);
      const covAfter = runway + q / hourlyBurn;
      const balGap = q > 0 && bal > 0 ? Math.max(0, stdArrival - covAfter) : 0;
      const downtime = initGap + balGap;
      const bufViol =
        bal > 0
          ? covAfter < stdArrival + cfg.safetyBufferHours
          : runway < emgArrival + cfg.safetyBufferHours;
      const freightSpend = q * effPremium + (q > 0 ? cfg.fixedExpediteCostInr : 0);
      const totalCost = baseProc + freightSpend + downtime * cfg.downtimeCostPerHourInr;

      const needsStdLeg = bal > 0;
      const needsEmgLeg = q > 0;
      const stdOnTime = !needsStdLeg || stdArrival <= stdDeadline;
      const emgOnTime = !needsEmgLeg || emgArrival <= emgDeadline;
      const legOnTime = stdOnTime && emgOnTime;

      costArrays[st.name][i] = totalCost;
      downtimeSums[st.name] += downtime;
      expSpendSums[st.name] += freightSpend;
      if (downtime > 0) stockoutCounts[st.name] += 1;
      else noStockoutCounts[st.name] += 1;
      if (legOnTime) onTimeCounts[st.name] += 1;
      if (bufViol) bufferViolCounts[st.name] += 1;
      if (feasible) feasibleCounts[st.name] += 1;
    }

    const done = i + 1;
    if (checkpoints.includes(done)) {
      for (const st of strategyDefs) {
        const slice = Array.from(costArrays[st.name].subarray(0, done)).sort((a, b) => a - b);
        const mean = slice.reduce((a, b) => a + b, 0) / done;
        const p95 = slice[Math.min(done - 1, Math.floor(done * 0.95))] ?? 0;
        convRecords[st.name].push({
          runs: done,
          expectedCostInr: Math.round(mean),
          p95CostInr: Math.round(p95),
        });
      }
    }
    if (onProgress && done % 2000 === 0) {
      onProgress(done, runs);
    }
  }

  const strategies: MonteCarloStrategyStats[] = strategyDefs.map((st) => {
    const arr = Array.from(costArrays[st.name]).sort((a, b) => a - b);
    const mean = arr.reduce((a, b) => a + b, 0) / runs;
    const variance = arr.reduce((acc, v) => acc + (v - mean) ** 2, 0) / Math.max(1, runs - 1);
    const ci95 = 1.96 * Math.sqrt(variance / runs);
    const p50 = arr[Math.min(runs - 1, Math.floor(runs * 0.5))] ?? 0;
    const p95Idx = Math.min(runs - 1, Math.floor(runs * 0.95));
    const p95 = arr[p95Idx] ?? 0;
    const tail = arr.slice(p95Idx);
    const cvar95 = tail.reduce((a, b) => a + b, 0) / Math.max(1, tail.length);
    const stockoutProb = Number((stockoutCounts[st.name] / runs).toFixed(4));

    return {
      strategy: st.name,
      fixedExpeditedUnits: st.units,
      expectedCostInr: Math.round(mean),
      p50CostInr: Math.round(p50),
      p95CostInr: Math.round(p95),
      cvar95CostInr: Math.round(cvar95),
      ci95HalfWidthInr: Math.round(ci95),
      expectedDowntimeHours: Number((downtimeSums[st.name] / runs).toFixed(2)),
      expectedExpeditedSpendInr: Math.round(expSpendSums[st.name] / runs),
      stockoutProbability: stockoutProb,
      noStockoutProbability: Number((noStockoutCounts[st.name] / runs).toFixed(4)),
      onTimeDeliveryProbability: Number((onTimeCounts[st.name] / runs).toFixed(4)),
      bufferViolationProbability: Number((bufferViolCounts[st.name] / runs).toFixed(4)),
      feasibleRate: Number((feasibleCounts[st.name] / runs).toFixed(4)),
      convergence: convRecords[st.name],
    };
  });

  return {
    runs,
    seed: cfg.seed,
    durationMs: Math.max(1, Math.round(performance.now() - t0)),
    label: "User-Adjustable Stress Assumptions — Illustrative Sensitivity Simulation",
    strategies,
  };
}
