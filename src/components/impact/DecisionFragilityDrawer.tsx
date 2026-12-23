"use client";

import { useRef, useState } from "react";
import { ChevronDown, ChevronUp, RotateCcw, ShieldAlert } from "lucide-react";
import { api, type FragilitySimulationResult } from "@/lib/api/client";
import { formatInr, formatNumberIn } from "@/lib/format";

export function DecisionFragilityDrawer({
  caseId,
  supplierId,
  simElapsedHours,
  simDowntimeRate,
}: {
  caseId: string;
  supplierId: string;
  simElapsedHours: number;
  simDowntimeRate: number;
}) {
  const [open, setOpen] = useState(false);
  const [delayDeltaHours, setDelayDeltaHours] = useState(0);
  const [capacityDeltaPct, setCapacityDeltaPct] = useState(0);
  const [freightPremiumDelta, setFreightPremiumDelta] = useState(0);
  const [consumptionDeltaPct, setConsumptionDeltaPct] = useState(0);
  const [approvalDeltaHours, setApprovalDeltaHours] = useState(0);
  const [simulateCertExpiry, setSimulateCertExpiry] = useState(false);
  const [simulateContradiction, setSimulateContradiction] = useState(false);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<FragilitySimulationResult | null>(null);
  const seqRef = useRef(0);

  const runSimulation = (overrides?: {
    delayDeltaHours?: number;
    capacityDeltaPct?: number;
    freightPremiumDelta?: number;
    consumptionDeltaPct?: number;
    approvalDeltaHours?: number;
    simulateCertExpiry?: boolean;
    simulateContradiction?: boolean;
  }) => {
    const seq = ++seqRef.current;
    setLoading(true);
    setErr(null);
    void api
      .simulateFragility(caseId, {
        supplierId,
        elapsedHours: simElapsedHours,
        perturbations: {
          delayDeltaHours: overrides?.delayDeltaHours ?? delayDeltaHours,
          capacityDeltaPct: overrides?.capacityDeltaPct ?? capacityDeltaPct,
          freightPremiumDelta: overrides?.freightPremiumDelta ?? freightPremiumDelta,
          consumptionDeltaPct: overrides?.consumptionDeltaPct ?? consumptionDeltaPct,
          approvalDeltaHours: overrides?.approvalDeltaHours ?? approvalDeltaHours,
          simulateCertExpiry: overrides?.simulateCertExpiry ?? simulateCertExpiry,
          simulateContradiction: overrides?.simulateContradiction ?? simulateContradiction,
          simulateDowntimeRatePerHour: simDowntimeRate,
        },
      })
      .then((res) => {
        if (seq === seqRef.current) setResult(res);
      })
      .catch((e: unknown) => {
        if (seq === seqRef.current) {
          setErr(e instanceof Error ? e.message : "Fragility simulation failed.");
        }
      })
      .finally(() => {
        if (seq === seqRef.current) setLoading(false);
      });
  };

  const resetSimulation = () => {
    setDelayDeltaHours(0);
    setCapacityDeltaPct(0);
    setFreightPremiumDelta(0);
    setConsumptionDeltaPct(0);
    setApprovalDeltaHours(0);
    setSimulateCertExpiry(false);
    setSimulateContradiction(false);
    runSimulation({
      delayDeltaHours: 0,
      capacityDeltaPct: 0,
      freightPremiumDelta: 0,
      consumptionDeltaPct: 0,
      approvalDeltaHours: 0,
      simulateCertExpiry: false,
      simulateContradiction: false,
    });
  };

  return (
    <div className="mt-5 rounded-[10px] border border-outline bg-canvas">
      <button
        type="button"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next && !result) runSimulation();
        }}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left text-[13px] font-semibold text-on-surface hover:bg-surface-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F4C5C]"
      >
        <span className="flex flex-wrap items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-[#D95D39]" aria-hidden="true" />
          <span>Stress Test Decision — How fragile is this decision?</span>
          <span className="rounded bg-[#FFF1E6] px-2 py-0.5 font-mono text-[10px] font-medium text-[#C14D17]">
            Sensitivity: +0h..+72h delay &amp; burn-rate tipping point
          </span>
        </span>
        {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
      </button>

      {open && (
        <div className="space-y-4 border-t border-outline p-4 text-[12px]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="rounded bg-[#FFF1E6] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#C14D17]">
              READ-ONLY STRESS SIMULATION — NO DB MUTATION
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={resetSimulation}
                className="inline-flex items-center gap-1 rounded border border-outline bg-surface px-2.5 py-1 text-[11px] font-medium hover:bg-surface-raised"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>Reset Simulation</span>
              </button>
              <button
                type="button"
                onClick={resetSimulation}
                className="rounded border border-outline-strong bg-surface px-2.5 py-1 text-[11px] font-medium hover:bg-surface-raised"
              >
                Restore Approved Plan
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <label className="space-y-1">
              <span className="block font-mono text-[10px] text-surface-secondary">
                Delay Delta ({delayDeltaHours >= 0 ? `+${delayDeltaHours}` : delayDeltaHours}h)
              </span>
              <input
                type="range"
                min={-12}
                max={48}
                step={2}
                value={delayDeltaHours}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setDelayDeltaHours(v);
                  runSimulation({ delayDeltaHours: v });
                }}
                className="w-full accent-[#0F4C5C]"
              />
            </label>
            <label className="space-y-1">
              <span className="block font-mono text-[10px] text-surface-secondary">
                Capacity Delta ({capacityDeltaPct >= 0 ? `+${capacityDeltaPct}` : capacityDeltaPct}%)
              </span>
              <input
                type="range"
                min={-80}
                max={50}
                step={5}
                value={capacityDeltaPct}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setCapacityDeltaPct(v);
                  runSimulation({ capacityDeltaPct: v });
                }}
                className="w-full accent-[#0F4C5C]"
              />
            </label>
            <label className="space-y-1">
              <span className="block font-mono text-[10px] text-surface-secondary">
                Freight Delta (+₹{freightPremiumDelta}/u)
              </span>
              <input
                type="range"
                min={0}
                max={1500}
                step={50}
                value={freightPremiumDelta}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setFreightPremiumDelta(v);
                  runSimulation({ freightPremiumDelta: v });
                }}
                className="w-full accent-[#0F4C5C]"
              />
            </label>
            <label className="space-y-1">
              <span className="block font-mono text-[10px] text-surface-secondary">
                Burn Delta ({consumptionDeltaPct >= 0 ? `+${consumptionDeltaPct}` : consumptionDeltaPct}%)
              </span>
              <input
                type="range"
                min={-30}
                max={50}
                step={5}
                value={consumptionDeltaPct}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setConsumptionDeltaPct(v);
                  runSimulation({ consumptionDeltaPct: v });
                }}
                className="w-full accent-[#0F4C5C]"
              />
            </label>
            <label className="space-y-1">
              <span className="block font-mono text-[10px] text-surface-secondary">
                Approval Delay (+{approvalDeltaHours}h)
              </span>
              <input
                type="range"
                min={0}
                max={16}
                step={1}
                value={approvalDeltaHours}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setApprovalDeltaHours(v);
                  runSimulation({ approvalDeltaHours: v });
                }}
                className="w-full accent-[#0F4C5C]"
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-4">
            <label className="inline-flex items-center gap-1.5 text-[11px]">
              <input
                type="checkbox"
                checked={simulateCertExpiry}
                onChange={(e) => {
                  setSimulateCertExpiry(e.target.checked);
                  runSimulation({ simulateCertExpiry: e.target.checked });
                }}
              />
              <span>Simulate Quality Cert Expiry</span>
            </label>
            <label className="inline-flex items-center gap-1.5 text-[11px]">
              <input
                type="checkbox"
                checked={simulateContradiction}
                onChange={(e) => {
                  setSimulateContradiction(e.target.checked);
                  runSimulation({ simulateContradiction: e.target.checked });
                }}
              />
              <span>Simulate Material Contradiction</span>
            </label>
          </div>

          {err && (
            <p role="alert" className="rounded border border-critical/40 bg-critical-container px-2.5 py-1.5 text-[11px] text-critical">
              {err}
            </p>
          )}

          {result && (
            <div className="space-y-2 rounded-[8px] border border-outline bg-surface p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[12px] font-bold text-on-surface">
                  Validity: {result.classification} {loading ? "(Updating...)" : ""}
                </span>
                <span className="font-mono text-[11px] text-surface-secondary">
                  Required Split: {formatNumberIn(result.requiredSplit.emergencyUnits)} emergency +{" "}
                  {formatNumberIn(result.requiredSplit.balanceUnits)} standard · Margin:{" "}
                  {result.margins.bufferMarginMinutes} min ({result.margins.bufferMarginSeconds}s)
                </span>
              </div>
              <p className="text-[11px] text-surface-secondary">{result.reasons.join(" ")}</p>
              {result.insights.unitCliffMessage && (
                <p className="font-mono text-[11px] font-semibold text-[#15803D]">
                  {result.insights.unitCliffMessage}
                </p>
              )}
              {result.insights.incrementalProtectionMessage && (
                <p className="font-mono text-[11px] font-semibold text-primary">
                  {result.insights.incrementalProtectionMessage}
                </p>
              )}
              <div className="grid grid-cols-2 gap-2 border-t border-outline pt-2 font-mono text-[11px] sm:grid-cols-5">
                <div>
                  <span className="block text-[10px] text-surface-muted">Break-Even Ceiling</span>
                  <span>
                    {result.boundaries.breakEvenFreightPremiumPerUnit
                      ? `${formatInr(result.boundaries.breakEvenFreightPremiumPerUnit)}/u`
                      : "—"}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] text-surface-muted">Nearest Unsafe</span>
                  <span>
                    {result.boundaries.nearestUnsafeAllocationUnits !== null
                      ? `${formatNumberIn(result.boundaries.nearestUnsafeAllocationUnits)} u`
                      : "—"}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] text-surface-muted">Max Supplier Delay</span>
                  <span>{result.boundaries.maxSupplierDelayHours ?? "—"}h</span>
                </div>
                <div>
                  <span className="block text-[10px] text-surface-muted">Max Burn Rate</span>
                  <span>{result.boundaries.maxDailyConsumptionRate ?? "—"}/d</span>
                </div>
                <div>
                  <span className="block text-[10px] text-surface-muted">Sim Savings vs Delay</span>
                  <span>{formatInr(result.economics.savingsVsDelayInr)}</span>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
