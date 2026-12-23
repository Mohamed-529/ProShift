"use client";

import { useEffect, useRef, useState } from "react";
import { Activity, ChevronDown, ChevronUp, Play, RotateCcw, XCircle } from "lucide-react";
import {
  runMonteCarloSensitivity,
  type MonteCarloConfig,
  type MonteCarloResult,
} from "@/domain/monte-carlo";
import { formatInr } from "@/lib/format";

export function MonteCarloPanel({
  availableInventoryUnits,
  dailyConsumptionUnits,
  orderQuantityUnits,
  baseStandardArrivalHours,
  baseEmergencyArrivalHours,
  safetyBufferHours,
  baseUnitPriceInr,
  downtimeCostPerHourInr,
  minimumSafeBridgeUnits,
  customExpediteUnits,
  confirmedCapacityUnits,
}: {
  availableInventoryUnits: number;
  dailyConsumptionUnits: number;
  orderQuantityUnits: number;
  baseStandardArrivalHours: number;
  baseEmergencyArrivalHours: number;
  safetyBufferHours: number;
  baseUnitPriceInr: number;
  downtimeCostPerHourInr: number;
  minimumSafeBridgeUnits: number;
  customExpediteUnits: number;
  confirmedCapacityUnits: number;
}) {
  const [open, setOpen] = useState(false);
  const [lateProbability, setLateProbability] = useState(0.374);
  const [delayCv, setDelayCv] = useState<0.3 | 0.5 | 0.8>(0.5);
  const [scfiMultiplier, setScfiMultiplier] = useState<1.0 | 1.38 | 2.27>(1.0);
  const [rankCorrelationRho, setRankCorrelationRho] = useState<0.0 | 0.35 | 0.7>(0.35);
  const [capeShockProbability, setCapeShockProbability] = useState(0.05);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<MonteCarloResult | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const runIdRef = useRef(0);

  useEffect(() => {
    return () => {
      runIdRef.current += 1;
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

  const buildConfig = (): MonteCarloConfig => ({
    runs: 10_000,
    seed: 20261222,
    availableInventoryUnits,
    dailyConsumptionUnits,
    orderQuantityUnits,
    baseStandardArrivalHours,
    baseEmergencyArrivalHours,
    safetyBufferHours,
    baseUnitPriceInr,
    baseExpeditePremiumPerUnitInr: 100,
    fixedExpediteCostInr: 0,
    downtimeCostPerHourInr,
    minimumSafeBridgeUnits,
    customExpediteUnits,
    confirmedCapacityUnits,
    lateProbability,
    meanLateDelayHours: 127.44, // 5.31d Sea-Intelligence June 2026 illustrative anchor
    delayCv,
    capeShockProbability,
    scfiMultiplier,
    rankCorrelationRho,
    consumptionCv: 0.05,
    freightCv: 0.1,
  });

  const handleRun = () => {
    if (running) return;
    runIdRef.current += 1;
    const myRunId = runIdRef.current;
    setRunning(true);
    const cfg = buildConfig();
    if (typeof Worker !== "undefined") {
      try {
        workerRef.current?.terminate();
        const worker = new Worker(new URL("../../workers/monte-carlo.worker.ts", import.meta.url));
        workerRef.current = worker;
        worker.onmessage = (ev: MessageEvent<{ type: string; result?: MonteCarloResult }>) => {
          if (myRunId !== runIdRef.current) {
            worker.terminate();
            return;
          }
          if (ev.data.type === "RESULT" && ev.data.result) {
            setResult(ev.data.result);
            setRunning(false);
            worker.terminate();
            workerRef.current = null;
          } else if (ev.data.type === "ERROR") {
            setRunning(false);
            worker.terminate();
            workerRef.current = null;
          }
        };
        worker.onerror = () => {
          if (myRunId !== runIdRef.current) {
            worker.terminate();
            return;
          }
          const fallback = runMonteCarloSensitivity(cfg);
          setResult(fallback);
          setRunning(false);
          worker.terminate();
          workerRef.current = null;
        };
        worker.postMessage({ type: "RUN", config: cfg });
        return;
      } catch {
        // Fallback to direct computation
      }
    }
    const res = runMonteCarloSensitivity(cfg);
    if (myRunId === runIdRef.current) {
      setResult(res);
      setRunning(false);
    }
  };

  const handleCancel = () => {
    runIdRef.current += 1;
    if (workerRef.current) {
      workerRef.current.postMessage({ type: "CANCEL" });
      workerRef.current.terminate();
      workerRef.current = null;
    }
    setRunning(false);
  };

  const handleReset = () => {
    setLateProbability(0.374);
    setDelayCv(0.5);
    setScfiMultiplier(1.0);
    setRankCorrelationRho(0.35);
    setCapeShockProbability(0.05);
    setResult(null);
  };

  return (
    <div className="mt-3 rounded-[10px] border border-outline bg-canvas">
      <button
        type="button"
        onClick={() => { setOpen((o) => !o); }}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left text-[13px] font-semibold text-on-surface hover:bg-surface-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F4C5C]"
      >
        <span className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-primary" aria-hidden="true" />
          <span>How resilient is this recovery plan? (10,000-Run Monte Carlo)</span>
        </span>
        {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
      </button>

      {open && (
        <div className="space-y-4 border-t border-outline p-4 text-[12px]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="rounded bg-surface px-2 py-0.5 font-mono text-[10px] font-semibold text-surface-secondary border border-outline">
              User-Adjustable Stress Assumptions — Illustrative Sensitivity Simulation
            </span>
            <span className="font-mono text-[10px] text-surface-muted">
              Anchor: Sea-Intelligence June 2026 (62.6% reliability, 5.31d late delay)
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <label className="space-y-1">
              <span className="block font-mono text-[10px] text-surface-secondary">Late Prob</span>
              <input
                type="number"
                min={0}
                max={1}
                step={0.05}
                value={lateProbability}
                onChange={(e) => { setLateProbability(Math.min(1, Math.max(0, Number(e.target.value)))); }}
                className="w-full rounded border border-outline bg-surface px-2 py-1 font-mono text-[11px]"
              />
            </label>
            <label className="space-y-1">
              <span className="block font-mono text-[10px] text-surface-secondary">Delay CV</span>
              <select
                value={delayCv}
                onChange={(e) => { setDelayCv(Number(e.target.value) as 0.3 | 0.5 | 0.8); }}
                className="w-full rounded border border-outline bg-surface px-2 py-1 font-mono text-[11px]"
              >
                <option value={0.3}>0.3 (Low)</option>
                <option value={0.5}>0.5 (Moderate)</option>
                <option value={0.8}>0.8 (Heavy tail)</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="block font-mono text-[10px] text-surface-secondary">SCFI Freight</span>
              <select
                value={scfiMultiplier}
                onChange={(e) => { setScfiMultiplier(Number(e.target.value) as 1.0 | 1.38 | 2.27); }}
                className="w-full rounded border border-outline bg-surface px-2 py-1 font-mono text-[11px]"
              >
                <option value={1.0}>1.0x Base</option>
                <option value={1.38}>1.38x Tight</option>
                <option value={2.27}>2.27x Crisis</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="block font-mono text-[10px] text-surface-secondary">Correlation ρ</span>
              <select
                value={rankCorrelationRho}
                onChange={(e) => { setRankCorrelationRho(Number(e.target.value) as 0.0 | 0.35 | 0.7); }}
                className="w-full rounded border border-outline bg-surface px-2 py-1 font-mono text-[11px]"
              >
                <option value={0}>0.00</option>
                <option value={0.35}>0.35</option>
                <option value={0.7}>0.70</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="block font-mono text-[10px] text-surface-secondary">Cape Shock</span>
              <input
                type="number"
                min={0}
                max={1}
                step={0.05}
                value={capeShockProbability}
                onChange={(e) => { setCapeShockProbability(Math.min(1, Math.max(0, Number(e.target.value)))); }}
                className="w-full rounded border border-outline bg-surface px-2 py-1 font-mono text-[11px]"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={running}
              onClick={handleRun}
              className="inline-flex items-center gap-1.5 rounded-[6px] bg-[#0F4C5C] px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-[#0B3A47] disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{running ? "Running 10,000 Simulations..." : "Run 10,000 Simulations"}</span>
            </button>
            <button
              type="button"
              disabled={!running}
              onClick={handleCancel}
              className="inline-flex items-center gap-1 rounded-[6px] border border-critical/40 bg-critical-container px-2.5 py-1.5 text-[11px] font-medium text-critical disabled:opacity-40"
            >
              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Cancel</span>
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1 rounded-[6px] border border-outline bg-surface px-2.5 py-1.5 text-[11px] font-medium hover:bg-surface-raised"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Reset assumptions</span>
            </button>
          </div>

          {result && (
            <div className="overflow-x-auto rounded-[8px] border border-outline bg-surface">
              <table className="w-full text-left font-mono text-[11px]">
                <thead className="border-b border-outline bg-surface-raised text-[10px] uppercase text-surface-secondary">
                  <tr>
                    <th className="px-3 py-2">Strategy</th>
                    <th className="px-3 py-2">Expected Economic Loss</th>
                    <th className="px-3 py-2">P50 Median</th>
                    <th className="px-3 py-2">P95 Loss</th>
                    <th className="px-3 py-2">CVaR 95%</th>
                    <th className="px-3 py-2">On-Time Delivery</th>
                    <th className="px-3 py-2">No-Stockout</th>
                    <th className="px-3 py-2">Stockout</th>
                    <th className="px-3 py-2">Feasibility Rate</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline">
                  {result.strategies.map((s) => (
                    <tr key={s.strategy}>
                      <td className="px-3 py-2 font-semibold">{s.strategy}</td>
                      <td className="px-3 py-2">{formatInr(s.expectedCostInr)}</td>
                      <td className="px-3 py-2">{formatInr(s.p50CostInr)}</td>
                      <td className="px-3 py-2">{formatInr(s.p95CostInr)}</td>
                      <td className="px-3 py-2">{formatInr(s.cvar95CostInr)}</td>
                      <td className="px-3 py-2">{(s.onTimeDeliveryProbability * 100).toFixed(1)}%</td>
                      <td className="px-3 py-2">{(s.noStockoutProbability * 100).toFixed(1)}%</td>
                      <td className="px-3 py-2">{(s.stockoutProbability * 100).toFixed(1)}%</td>
                      <td className="px-3 py-2">{(s.feasibleRate * 100).toFixed(1)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="border-t border-outline px-3 py-1.5 font-mono text-[10px] text-surface-muted">
                {result.runs.toLocaleString("en-IN")} CRN futures (seed {result.seed}) computed in {result.durationMs}ms
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
