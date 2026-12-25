"use client";

import { useCallback, useEffect, useState, type ChangeEvent } from "react";
import { CloudRain, Edit3, Layers, Plus, Trash2, Upload } from "lucide-react";
import { api, ApiClientError } from "@/lib/api/client";
import type {
  BomBlastRadiusPayload,
  CorridorRiskPayload,
  StoredBomSku,
} from "@/lib/api/types";
import type { RolePermissions } from "@/hooks/useAuthSession";
import { formatInr, formatInrCompact, formatNumberIn } from "@/lib/format";
import { Drawer } from "@/components/ui/Drawer";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ToastBanner, type ToastMessage } from "@/components/ui/ToastBanner";

export function BomAndCorridorSection({
  caseId,
  supplierCount,
  permissions,
  onReload,
}: {
  caseId: string;
  supplierCount: number;
  permissions: RolePermissions;
  onReload: () => Promise<void>;
}) {
  const [bom, setBom] = useState<BomBlastRadiusPayload | null>(null);
  const [corridor, setCorridor] = useState<CorridorRiskPayload | null>(null);
  const [stormSim, setStormSim] = useState(false);
  const [bomDrawerOpen, setBomDrawerOpen] = useState(false);
  const [editSkus, setEditSkus] = useState<StoredBomSku[]>([]);
  const [csvText, setCsvText] = useState("");
  const [savingBom, setSavingBom] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const fetchBoth = useCallback(
    async (stormFlag: boolean) => {
      try {
        const [bomRes, corrRes] = await Promise.all([
          api.getCaseBom(caseId),
          api.getCorridorRisk(caseId, { simulateStormShock: stormFlag }),
        ]);
        setBom(bomRes);
        setEditSkus(bomRes.skus);
        setCorridor(corrRes);
      } catch {
        // Non-blocking enrichment on recovery desk
      }
    },
    [caseId]
  );

  useEffect(() => {
    void fetchBoth(stormSim);
  }, [fetchBoth, stormSim, supplierCount]);

  const handleCsvFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setCsvText(text);
  };

  const handleSaveBom = async (mode: "MANUAL" | "CSV") => {
    setSavingBom(true);
    setToast(null);
    try {
      const updated = await api.updateCaseBom(
        caseId,
        mode === "CSV" ? { csvContent: csvText } : { skus: editSkus }
      );
      setBom(updated);
      setEditSkus(updated.skus);
      setCsvText("");
      setBomDrawerOpen(false);
      await onReload();
      setToast({
        tone: "success",
        text: `Multi-SKU BOM rationing updated (${updated.skus.length} SKU lines).`,
      });
    } catch (err) {
      setToast({
        tone: "error",
        text: err instanceof ApiClientError ? err.message : "Failed to update BOM.",
      });
    } finally {
      setSavingBom(false);
    }
  };

  const addBlankSku = () => {
    const nextNum = editSkus.length + 1;
    setEditSkus([
      ...editSkus,
      {
        skuId: `SKU-LINE-${nextNum}`,
        skuName: `Production Line ${nextNum}`,
        componentsPerSku: 1,
        dailyDemandSkus: 150,
        contributionMarginPerSku: 4000,
        revenuePerSku: 14000,
        contractPenaltyPerUnservedSku: 500,
        priorityOverride: "STANDARD",
      },
    ]);
  };

  return (
    <div className="space-y-6">
      <ToastBanner message={toast} onDismiss={() => { setToast(null); }} />

      {/* 1. Dynamic Multi-Corridor Live Weather & Logistics Shock */}
      {corridor && corridor.corridors.length > 0 && (
        <section
          aria-label="Global Multi-Corridor Freight and Weather Telemetry"
          className="rounded-[10px] border border-outline bg-surface p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-outline pb-3.5">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <CloudRain className="h-4 w-4 text-primary" aria-hidden="true" />
                <h2 className="text-[16px] font-semibold text-on-surface">
                  Live Multi-Corridor Freight &amp; Weather Shock ({corridor.plantCity} Plant)
                </h2>
                <span className="rounded bg-primary-container px-2 py-0.5 font-mono text-[10px] font-semibold text-[#0F4C5C]">
                  {corridor.corridors[0]?.weatherSource === "OPEN_METEO_LIVE"
                    ? "OPEN-METEO GLOBAL LIVE"
                    : "DETERMINISTIC FALLBACK"}
                </span>
              </div>
              <p className="mt-0.5 text-[12px] text-surface-secondary">
                Geocodes every supplier origin city to {corridor.plantCity} across ROAD, SEA, and AIR corridors to quantify transit shock and decision cutoff compression.
              </p>
            </div>

            <button
              type="button"
              aria-pressed={stormSim}
              onClick={() => { setStormSim((s) => !s); }}
              className={`w-full rounded-[6px] border px-3 py-1.5 text-[12px] font-medium sm:w-auto ${
                stormSim
                  ? "border-critical/40 bg-critical-container text-critical"
                  : "border-outline-strong bg-surface text-on-surface hover:bg-surface-raised"
              }`}
            >
              {stormSim ? "Storm Stress Active (Reset Live)" : "Stress-Test Severe Storm"}
            </button>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {corridor.corridors.map((c) => (
              <div
                key={c.supplierId}
                className="min-w-0 rounded-[8px] border border-outline bg-canvas p-3.5 text-[12px]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="truncate font-semibold text-on-surface">
                    {c.supplierName} ({c.supplierId})
                  </span>
                  <StatusBadge
                    label={c.severity === "NOMINAL" ? "NOMINAL" : c.severity === "MODERATE_DISRUPTION" ? "MODERATE" : "SHOCK"}
                    tone={c.severity === "NOMINAL" ? "verified" : c.severity === "MODERATE_DISRUPTION" ? "deadline" : "critical"}
                  />
                </div>
                <p className="mt-1 font-mono text-[11px] text-surface-secondary">
                  {c.originCity} → {c.destinationCity} • {c.corridorMode} ({c.distanceKm} km)
                </p>
                <div className="mt-2.5 grid grid-cols-2 gap-2 border-t border-outline pt-2 font-mono text-[11px] tabular-nums">
                  <div>
                    <span className="block text-surface-muted">Origin Gust / Rain</span>
                    <span className="font-semibold text-on-surface">
                      {c.originWeather.windGustsKmh} km/h • {c.originWeather.precipitationMm} mm
                    </span>
                  </div>
                  <div>
                    <span className="block text-surface-muted">Adjusted Transit</span>
                    <span className="font-semibold text-on-surface">
                      {c.baseDeliveryHours}h → {c.adjustedDeliveryHours}h (+{c.weatherDelayHours}h)
                    </span>
                  </div>
                </div>
                {c.shockedSafeCutoffHours !== null && Number(c.cutoffCompressionHours) > 0 && (
                  <p className="mt-2 rounded bg-critical-container/70 px-2 py-1 font-mono text-[11px] font-semibold text-critical">
                    Safe cutoff compressed by -{c.cutoffCompressionHours}h (now {c.shockedSafeCutoffHours}h)
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 2. Multi-SKU BOM Blast-Radius & Line Rationing */}
      {bom && (
        <section
          aria-label="Multi-SKU BOM Blast-Radius and Line Rationing"
          className="rounded-[10px] border border-outline bg-surface p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-outline pb-3.5">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Layers className="h-4 w-4 text-primary" aria-hidden="true" />
                <h2 className="text-[16px] font-semibold text-on-surface">
                  Multi-SKU BOM Blast-Radius &amp; Margin-Optimal Rationing
                </h2>
                <span className="rounded border border-outline bg-canvas px-2 py-0.5 font-mono text-[10px] font-semibold text-surface-secondary">
                  {bom.source === "CONFIGURED_CASE_BOM" ? `${bom.skus.length} CONFIGURED SKUS` : "BASELINE LINE"}
                </span>
              </div>
              <p className="mt-0.5 text-[12px] text-surface-secondary">
                Allocates {formatNumberIn(bom.availableComponentUnits)} on-hand {bom.componentId} units across downstream SKUs over a {bom.planningHorizonHours}h horizon to protect highest margin &amp; SLA penalties.
              </p>
            </div>

            {permissions.canWriteCase && (
              <button
                type="button"
                onClick={() => { setBomDrawerOpen(true); }}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-[6px] border border-outline-strong bg-surface px-3 py-1.5 text-[12px] font-medium text-on-surface hover:bg-surface-raised sm:w-auto"
              >
                <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Configure BOM / Upload CSV</span>
              </button>
            )}
          </div>

          {/* 3 Summary Metrics */}
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-[8px] border border-outline bg-canvas p-3.5">
              <span className="text-[11px] font-medium text-surface-secondary">Protected Contribution Margin</span>
              <div className="mt-1 font-mono text-[20px] font-semibold text-on-surface tabular-nums">
                {formatInrCompact(bom.totalProtectedMargin)}
              </div>
              <span className="font-mono text-[11px] text-surface-muted">
                Revenue protected: {formatInrCompact(bom.totalProtectedRevenue)}
              </span>
            </div>

            <div className="rounded-[8px] border border-[#15803D]/30 bg-[#ECFDF5]/60 p-3.5">
              <span className="text-[11px] font-medium text-[#15803D]">Net Gain vs Uniform Line Cut</span>
              <div className="mt-1 font-mono text-[20px] font-semibold text-[#15803D] tabular-nums">
                +{formatInr(bom.netEconomicGainVsUniformCut)}
              </div>
              <span className="font-mono text-[11px] text-surface-secondary">
                Unserved SLA penalty: {formatInr(bom.totalUnservedPenalty)}
              </span>
            </div>

            <div className="rounded-[8px] border border-outline bg-canvas p-3.5">
              <span className="text-[11px] font-medium text-surface-secondary">Critical-Line Runway Extension</span>
              <div className="mt-1 font-mono text-[20px] font-semibold text-primary tabular-nums">
                {bom.unrationedRunwayHours}h → {bom.topPriorityOnlyRunwayHours}h
              </div>
              <span className="font-mono text-[11px] text-surface-secondary">
                +{bom.runwayExtensionHours}h extra decision survival window
              </span>
            </div>
          </div>

          {/* Responsive SKU Allocation Table */}
          <div className="mt-4 overflow-x-auto rounded-[8px] border border-outline">
            <table className="w-full border-collapse text-left text-[12px]">
              <thead className="border-b border-outline bg-surface-raised text-[11px] font-semibold text-surface-secondary">
                <tr>
                  <th className="px-3.5 py-2.5">Downstream SKU</th>
                  <th className="px-3 py-2.5">BOM Qty</th>
                  <th className="px-3 py-2.5">Yield / Comp</th>
                  <th className="px-3 py-2.5">Allocated / Demand</th>
                  <th className="px-3 py-2.5">Protected Margin</th>
                  <th className="px-3.5 py-2.5 text-right">Line Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline">
                {bom.allocations.map((a) => (
                  <tr key={a.skuId} className="hover:bg-surface-raised/50">
                    <td className="px-3.5 py-2.5">
                      <div className="flex flex-wrap items-center gap-1.5 font-medium text-on-surface">
                        <span>{a.skuName}</span>
                        {a.priorityOverride === "CRITICAL" && (
                          <span className="rounded bg-primary-container px-1.5 py-0.5 font-mono text-[9px] font-semibold text-[#0F4C5C]">
                            CRITICAL
                          </span>
                        )}
                      </div>
                      <div className="font-mono text-[11px] text-surface-muted">{a.skuId}</div>
                    </td>
                    <td className="px-3 py-2.5 font-mono tabular-nums">{a.componentsPerSku}/SKU</td>
                    <td className="px-3 py-2.5 font-mono tabular-nums">{formatInr(a.economicYieldPerComponent)}</td>
                    <td className="px-3 py-2.5 font-mono tabular-nums">
                      {formatNumberIn(a.allocatedSkus)} / {formatNumberIn(a.horizonDemandSkus)} ({a.fillRatePct}%)
                    </td>
                    <td className="px-3 py-2.5 font-mono tabular-nums">{formatInrCompact(a.protectedMargin)}</td>
                    <td className="px-3.5 py-2.5 text-right">
                      <StatusBadge
                        label={a.action.replace("_", " ")}
                        tone={
                          a.action === "FULL_RATE"
                            ? "verified"
                            : a.action === "THROTTLE"
                              ? "deadline"
                              : "critical"
                        }
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* BOM Editor & CSV Upload Drawer */}
      <Drawer
        open={bomDrawerOpen}
        onClose={() => { setBomDrawerOpen(false); }}
        title="Configure Case Multi-SKU BOM"
        subtitle={`Dynamic SKU rationing for ${caseId} — upload CSV or edit lines`}
      >
        <div className="space-y-4 text-[12px]">
          <div className="rounded-[8px] border border-outline bg-canvas p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-on-surface">Option 1: Upload or Paste BOM (.csv)</span>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-outline-strong bg-surface px-2.5 py-1 text-[11px] font-medium hover:bg-surface-raised">
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Choose .csv</span>
                <input type="file" accept=".csv,text/csv" onChange={(e) => void handleCsvFile(e)} className="hidden" />
              </label>
            </div>
            <p className="mt-1 font-mono text-[10px] text-surface-muted">
              Columns: skuId,skuName,componentsPerSku,dailyDemandSkus,contributionMarginPerSku,revenuePerSku,contractPenaltyPerUnservedSku,priorityOverride
            </p>
            <textarea
              rows={4}
              value={csvText}
              onChange={(e) => { setCsvText(e.target.value); }}
              placeholder="SKU-A,EV Brake Line,2,200,9000,28000,3000,CRITICAL"
              className="mt-2 w-full rounded-[6px] border border-outline-strong bg-surface p-2 font-mono text-[12px]"
            />
            {csvText.trim().length > 0 && (
              <button
                type="button"
                disabled={savingBom}
                onClick={() => void handleSaveBom("CSV")}
                className="mt-2 w-full rounded-[6px] bg-primary px-3 py-2 text-[12px] font-medium text-on-primary hover:bg-primary-hover disabled:opacity-50"
              >
                {savingBom ? "Importing CSV..." : "Import CSV & Recalculate Blast-Radius"}
              </button>
            )}
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-on-surface">Option 2: Interactive SKU Editor ({editSkus.length})</span>
              <button
                type="button"
                onClick={addBlankSku}
                className="inline-flex items-center gap-1 rounded border border-outline-strong bg-surface px-2.5 py-1 text-[11px] font-medium hover:bg-surface-raised"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Add SKU Line</span>
              </button>
            </div>

            {editSkus.map((sku, idx) => (
              <div key={`${sku.skuId}-${idx}`} className="space-y-2 rounded-[8px] border border-outline bg-surface-raised p-3">
                <div className="flex items-center justify-between gap-2">
                  <input
                    value={sku.skuId}
                    aria-label={`SKU ID ${idx + 1}`}
                    onChange={(e) => {
                      const next = [...editSkus];
                      next[idx] = { ...sku, skuId: e.target.value };
                      setEditSkus(next);
                    }}
                    className="w-32 rounded border border-outline-strong bg-surface px-2 py-1 font-mono text-[12px]"
                  />
                  <select
                    value={sku.priorityOverride}
                    aria-label={`SKU Priority ${idx + 1}`}
                    onChange={(e) => {
                      const next = [...editSkus];
                      next[idx] = { ...sku, priorityOverride: e.target.value as "CRITICAL" | "STANDARD" };
                      setEditSkus(next);
                    }}
                    className="rounded border border-outline-strong bg-surface px-2 py-1 text-[11px]"
                  >
                    <option value="STANDARD">STANDARD</option>
                    <option value="CRITICAL">CRITICAL</option>
                  </select>
                  {editSkus.length > 1 && (
                    <button
                      type="button"
                      aria-label={`Remove ${sku.skuId}`}
                      onClick={() => { setEditSkus(editSkus.filter((_, i) => i !== idx)); }}
                      className="rounded p-1 text-critical hover:bg-critical-container"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
                <input
                  value={sku.skuName}
                  aria-label={`SKU Name ${idx + 1}`}
                  onChange={(e) => {
                    const next = [...editSkus];
                    next[idx] = { ...sku, skuName: e.target.value };
                    setEditSkus(next);
                  }}
                  placeholder="SKU description"
                  className="w-full rounded border border-outline-strong bg-surface px-2 py-1 text-[12px]"
                />
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div>
                    <span className="block text-[10px] text-surface-muted">Comp/SKU</span>
                    <input
                      type="number"
                      min={1}
                      value={sku.componentsPerSku}
                      onChange={(e) => {
                        const next = [...editSkus];
                        next[idx] = { ...sku, componentsPerSku: Math.max(1, Number(e.target.value)) };
                        setEditSkus(next);
                      }}
                      className="w-full rounded border border-outline-strong bg-surface px-2 py-1 font-mono text-[12px]"
                    />
                  </div>
                  <div>
                    <span className="block text-[10px] text-surface-muted">Daily SKUs</span>
                    <input
                      type="number"
                      min={1}
                      value={sku.dailyDemandSkus}
                      onChange={(e) => {
                        const next = [...editSkus];
                        next[idx] = { ...sku, dailyDemandSkus: Math.max(1, Number(e.target.value)) };
                        setEditSkus(next);
                      }}
                      className="w-full rounded border border-outline-strong bg-surface px-2 py-1 font-mono text-[12px]"
                    />
                  </div>
                  <div>
                    <span className="block text-[10px] text-surface-muted">Margin ₹</span>
                    <input
                      type="number"
                      min={0}
                      value={sku.contributionMarginPerSku}
                      onChange={(e) => {
                        const next = [...editSkus];
                        next[idx] = { ...sku, contributionMarginPerSku: Math.max(0, Number(e.target.value)) };
                        setEditSkus(next);
                      }}
                      className="w-full rounded border border-outline-strong bg-surface px-2 py-1 font-mono text-[12px]"
                    />
                  </div>
                  <div>
                    <span className="block text-[10px] text-surface-muted">Penalty ₹</span>
                    <input
                      type="number"
                      min={0}
                      value={sku.contractPenaltyPerUnservedSku}
                      onChange={(e) => {
                        const next = [...editSkus];
                        next[idx] = { ...sku, contractPenaltyPerUnservedSku: Math.max(0, Number(e.target.value)) };
                        setEditSkus(next);
                      }}
                      className="w-full rounded border border-outline-strong bg-surface px-2 py-1 font-mono text-[12px]"
                    />
                  </div>
                </div>
              </div>
            ))}

            <button
              type="button"
              disabled={savingBom || editSkus.length === 0}
              onClick={() => void handleSaveBom("MANUAL")}
              className="w-full rounded-[6px] bg-primary px-4 py-2.5 text-[13px] font-medium text-on-primary hover:bg-primary-hover disabled:opacity-50"
            >
              {savingBom ? "Saving BOM..." : "Save Multi-SKU BOM & Recalculate"}
            </button>
          </div>
        </div>
      </Drawer>
    </div>
  );
}
