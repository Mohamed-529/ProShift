"use client";

import { useCallback, useEffect, useState } from "react";
import { Download, GitFork } from "lucide-react";
import { api } from "@/lib/api/client";
import type { MultiSupplierPlanPayload } from "@/lib/api/types";
import { formatInr, formatInrCompact, formatNumberIn } from "@/lib/format";
import { StatusBadge } from "@/components/ui/StatusBadge";

export function MultiSupplierOptimizerSection({
  caseId,
  supplierCount,
}: {
  caseId: string;
  supplierCount: number;
}) {
  const [plan, setPlan] = useState<MultiSupplierPlanPayload | null>(null);
  const [onlyEligible, setOnlyEligible] = useState(true);
  const [includeWeather, setIncludeWeather] = useState(false);
  const [loading, setLoading] = useState(false);

  const loadPlan = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getMultiSupplierPlan(caseId, {
        onlyEligible,
        includeCorridorWeatherDelay: includeWeather,
      });
      setPlan(res);
    } catch {
      // keep existing state if transient
    } finally {
      setLoading(false);
    }
  }, [caseId, onlyEligible, includeWeather]);

  useEffect(() => {
    void loadPlan();
  }, [loadPlan, supplierCount]);

  const exportSplitCsv = () => {
    if (!plan || plan.allocations.length === 0) return;
    const rows = [
      "supplierId,supplierName,role,allocatedUnits,sharePct,arrivalHours,baseUnitPrice,landedUnitCost,dutyTaxCost,freightCost,fixedSetupCost,totalSupplierLandedCost",
      ...plan.allocations.map(
        (a) =>
          `${a.supplierId},"${a.supplierName.replace(/"/g, '""')}",${a.role},${a.allocatedUnits},${a.sharePct},${a.arrivalHours},${a.baseUnitPrice},${a.landedUnitCost},${a.dutyTaxCost},${a.freightCost},${a.fixedSetupCost},${a.totalSupplierLandedCost}`
      ),
    ];
    const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${plan.caseId}-multi-supplier-split-po.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  if (!plan) return null;

  return (
    <section
      aria-label="Multi-Supplier Split Award and Landed-Cost Optimizer"
      className="rounded-[10px] border border-outline bg-surface p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-outline pb-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <GitFork className="h-4 w-4 text-primary" aria-hidden="true" />
            <h2 className="text-[18px] font-semibold text-on-surface">
              Multi-Supplier Capacity, MOQ &amp; Landed-Cost Split Optimizer
            </h2>
            <StatusBadge
              label={
                plan.status === "OPTIMAL_MULTI_SUPPLIER_SPLIT"
                  ? "MULTI-VENDOR SPLIT"
                  : plan.status === "OPTIMAL_SINGLE_SUPPLIER"
                    ? "SINGLE VENDOR OPTIMAL"
                    : plan.status === "PARTIAL_CAPACITY_SHORTFALL"
                      ? "CAPACITY SHORTFALL"
                      : "NO ELIGIBLE VENDOR"
              }
              tone={
                plan.status === "OPTIMAL_MULTI_SUPPLIER_SPLIT" || plan.status === "OPTIMAL_SINGLE_SUPPLIER"
                  ? "verified"
                  : "deadline"
              }
            />
          </div>
          <p className="mt-1 text-[13px] text-surface-secondary">
            Solves staggered fast-bridge + bulk allocations across all {supplierCount} case suppliers with MOQ, lot-size, freight, setup, and duty/GST landed costs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={!onlyEligible}
            onClick={() => { setOnlyEligible((v) => !v); }}
            className={`rounded-[6px] border px-3 py-1.5 text-[12px] font-medium ${
              !onlyEligible
                ? "border-primary bg-primary-container text-[#0F4C5C]"
                : "border-outline-strong bg-surface text-on-surface hover:bg-surface-raised"
            }`}
          >
            {onlyEligible ? "Verified Eligible Only" : "Simulating All Suppliers"}
          </button>
          <button
            type="button"
            aria-pressed={includeWeather}
            onClick={() => { setIncludeWeather((v) => !v); }}
            className={`rounded-[6px] border px-3 py-1.5 text-[12px] font-medium ${
              includeWeather
                ? "border-primary bg-primary-container text-[#0F4C5C]"
                : "border-outline-strong bg-surface text-on-surface hover:bg-surface-raised"
            }`}
          >
            {includeWeather ? "Weather Transit Delay: ON" : "Include Weather Delay"}
          </button>
          {plan.allocations.length > 0 && (
            <button
              type="button"
              onClick={exportSplitCsv}
              className="inline-flex items-center gap-1.5 rounded-[6px] border border-outline-strong bg-surface px-3 py-1.5 text-[12px] font-medium text-on-surface hover:bg-surface-raised"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Export Split PO (.csv)</span>
            </button>
          )}
        </div>
      </div>

      <div className={`mt-4 space-y-4 transition-opacity ${loading ? "opacity-60" : "opacity-100"}`}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-[8px] border border-outline bg-canvas p-3.5">
            <span className="text-[11px] text-surface-secondary">Portfolio Allocation</span>
            <div className="mt-1 font-mono text-[18px] font-semibold text-on-surface tabular-nums">
              {formatNumberIn(plan.totalAllocatedUnits)} / {formatNumberIn(plan.requiredQuantityUnits)} u
            </div>
            <span className="font-mono text-[11px] text-surface-muted">
              {plan.activeSupplierCount} active supplier(s)
            </span>
          </div>

          <div className="rounded-[8px] border border-outline bg-canvas p-3.5">
            <span className="text-[11px] text-surface-secondary">Total Landed Procurement</span>
            <div className="mt-1 font-mono text-[18px] font-semibold text-on-surface tabular-nums">
              {formatInrCompact(plan.totalLandedProcurementCost)}
            </div>
            <span className="font-mono text-[11px] text-surface-muted">
              Includes freight, duty &amp; setup
            </span>
          </div>

          <div className="rounded-[8px] border border-outline bg-canvas p-3.5">
            <span className="text-[11px] text-surface-secondary">Total Operational Cost</span>
            <div className="mt-1 font-mono text-[18px] font-semibold text-on-surface tabular-nums">
              {formatInrCompact(plan.totalPortfolioOperationalCost)}
            </div>
            <span className="font-mono text-[11px] text-surface-muted">
              Residual downtime: {plan.residualDowntimeHours}h
            </span>
          </div>

          <div className="rounded-[8px] border border-[#15803D]/30 bg-[#ECFDF5]/60 p-3.5">
            <span className="text-[11px] text-[#15803D]">Savings vs Best Single Supplier</span>
            <div className="mt-1 font-mono text-[18px] font-semibold text-[#15803D] tabular-nums">
              {plan.savingsVsBestSingleSupplier !== null
                ? formatInr(plan.savingsVsBestSingleSupplier)
                : "Capacity Bridge"}
            </div>
            <span className="font-mono text-[11px] text-surface-secondary">
              {plan.bestSingleSupplierId
                ? `vs ${plan.bestSingleSupplierId} (${formatInrCompact(plan.bestSingleSupplierOperationalCost)})`
                : "No single supplier has full capacity"}
            </span>
          </div>
        </div>

        {plan.allocations.length === 0 ? (
          <p className="rounded-[8px] border border-outline bg-canvas p-4 text-[13px] text-surface-secondary">
            No verified eligible suppliers have confirmed capacity yet. Toggle &ldquo;Simulating All Suppliers&rdquo; above to preview indicative split awards across unverified candidates.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-[8px] border border-outline">
            <table className="w-full border-collapse text-left text-[12px]">
              <thead className="border-b border-outline bg-surface-raised text-[11px] font-semibold text-surface-secondary">
                <tr>
                  <th className="px-4 py-2.5">Awarded Supplier</th>
                  <th className="px-3 py-2.5">Role</th>
                  <th className="px-3 py-2.5">Allocated Qty</th>
                  <th className="px-3 py-2.5">Arrival ETA</th>
                  <th className="px-3 py-2.5">Landed / Unit</th>
                  <th className="px-4 py-2.5 text-right">Total Landed PO</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline">
                {plan.allocations.map((a) => (
                  <tr key={a.supplierId} className="hover:bg-surface-raised/50">
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-on-surface">{a.supplierName}</div>
                      <div className="font-mono text-[11px] text-surface-muted">{a.supplierId}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      <StatusBadge
                        label={a.role.replace(/_/g, " ")}
                        tone={a.role === "FAST_BRIDGE" ? "deadline" : "verified"}
                      />
                    </td>
                    <td className="px-3 py-2.5 font-mono tabular-nums">
                      {formatNumberIn(a.allocatedUnits)} u ({a.sharePct}%)
                    </td>
                    <td className="px-3 py-2.5 font-mono tabular-nums">{a.arrivalHours}h</td>
                    <td className="px-3 py-2.5 font-mono tabular-nums">
                      {formatInr(a.landedUnitCost)}{" "}
                      <span className="text-[10px] text-surface-muted">(base {formatInr(a.baseUnitPrice)})</span>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold text-on-surface tabular-nums">
                      {formatInr(a.totalSupplierLandedCost)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
