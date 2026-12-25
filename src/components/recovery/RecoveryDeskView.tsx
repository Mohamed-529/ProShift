"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Plus,
  ShieldCheck,
} from "lucide-react";
import type { CaseWorkspaceData } from "@/hooks/useCaseWorkspace";
import type { RolePermissions } from "@/hooks/useAuthSession";
import { api, ApiClientError } from "@/lib/api/client";
import type { StoredSupplier } from "@/lib/api/types";
import { formatCountdownHms, formatInr, formatInrCompact, formatNumberIn } from "@/lib/format";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ToastBanner, type ToastMessage } from "@/components/ui/ToastBanner";
import { SupplierModal } from "@/components/demo/CaseAndSupplierModals";
import { BomAndCorridorSection } from "@/components/recovery/BomAndCorridorSection";

interface PortConditionsState {
  portName: string;
  coordinates: string;
  source: "OPEN_METEO_LIVE" | "DETERMINISTIC_FALLBACK";
  temperatureC: number;
  windSpeedKmh: number;
  windGustsKmh: number;
  advisory: string;
}

let cachedPortConditions: PortConditionsState | null = null;

export function RecoveryDeskView({
  data,
  permissions,
  onReload,
  onApplyHydrated,
}: {
  data: CaseWorkspaceData;
  permissions: RolePermissions;
  onReload: () => Promise<void>;
  onApplyHydrated?: (nextData: CaseWorkspaceData) => void;
}) {
  const { caseDoc, suppliers, analysis } = data;
  const inv = caseDoc.inventory;
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [expandedSupId, setExpandedSupId] = useState<string | null>(null);
  const [portCond, setPortCond] = useState<PortConditionsState | null>(cachedPortConditions);

  useEffect(() => {
    if (cachedPortConditions) return;
    let cancelled = false;
    fetch("/api/v1/external/port-conditions")
      .then((r) => (r.ok ? r.json() : null))
      .then((res: { ok?: boolean; data?: PortConditionsState } | null) => {
        if (!cancelled && res?.ok && res.data) {
          cachedPortConditions = res.data;
          setPortCond(res.data);
        }
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, []);
  const [supplierModalOpen, setSupplierModalOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<StoredSupplier | undefined>(undefined);

  // Drift-free live countdown based on server-derived remainingDecisionHours
  const serverRemaining =
    analysis.deadline.remainingDecisionHours !== null
      ? Number(analysis.deadline.remainingDecisionHours)
      : null;
  const [liveRemaining, setLiveRemaining] = useState<number | null>(serverRemaining);

  useEffect(() => {
    setLiveRemaining(serverRemaining);
    if (serverRemaining === null || caseDoc.inventory.isSyntheticAssumption) return;
    const fetchedAt = Date.now();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "hidden") return;
      const elapsedSec = (Date.now() - fetchedAt) / 1000;
      setLiveRemaining(Math.max(0, serverRemaining - elapsedSec / 3600));
    }, 1000);
    return () => { window.clearInterval(timer); };
  }, [serverRemaining, caseDoc.inventory.isSyntheticAssumption]);

  const countdown = formatCountdownHms(liveRemaining);
  const topVoI = analysis.voi.rankedRequests[0] ?? null;
  const fallback = suppliers.find((s) => s.id === analysis.deadline.fallbackSupplierId) ?? null;
  const coverageHours = Number(analysis.inventoryRunway.coverageHours);
  const cutoffHours =
    analysis.deadline.totalDecisionWindowHours !== null
      ? Number(analysis.deadline.totalDecisionWindowHours)
      : 18;
  const approvalEndHours = cutoffHours + inv.approvalDurationHours;
  const fallbackArrivalAtCutoff = approvalEndHours + (fallback ? fallback.deliveryHours : 96);
  const immediateArrivalHours =
    inv.approvalDurationHours + (fallback ? fallback.deliveryHours : 96);

  const handleAnalyze = async () => {
    setAnalyzing(true);
    setToast(null);
    try {
      await api.analyzeCase(caseDoc.caseId);
      await onReload();
      setToast({ tone: "success", text: "Analysis completed and recommendation refreshed." });
    } catch (err) {
      setToast({
        tone: "error",
        text: err instanceof ApiClientError ? err.message : "Analysis failed.",
      });
    } finally {
      setAnalyzing(false);
    }
  };

  const handlePreset = async (preset: "A_CHENNAI_ECU" | "B_EV_BATTERY" | "C_ZERO_BUFFER") => {
    setAnalyzing(true);
    setToast(null);
    try {
      const res = await api.switchDemoPreset(preset);
      if (res.initialWorkspace && onApplyHydrated) {
        onApplyHydrated(res.initialWorkspace as CaseWorkspaceData);
      } else {
        await onReload();
      }
      setToast({ tone: "success", text: `Loaded scenario preset: ${preset}` });
    } catch (err) {
      setToast({
        tone: "error",
        text: err instanceof ApiClientError ? err.message : "Failed to switch preset.",
      });
    } finally {
      setAnalyzing(false);
    }
  };

  return (
    <div className="space-y-6">
      <ToastBanner message={toast} onDismiss={() => { setToast(null); }} />

      {/* Scenario Presets (Isolated Demo Only) */}
      {permissions.isDemoWorkspace && (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-outline bg-nav-surface px-4 py-2.5 text-[12px]">
          <span className="font-semibold uppercase tracking-wider text-surface-muted">
            Scenario Presets
          </span>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={analyzing}
              onClick={() => void handlePreset("A_CHENNAI_ECU")}
              className="rounded-[6px] border border-outline-strong bg-surface px-3 py-1 font-medium text-on-surface hover:bg-surface-raised disabled:opacity-50"
            >
              Preset A: Chennai Brake ECU
            </button>
            <button
              type="button"
              disabled={analyzing}
              onClick={() => void handlePreset("B_EV_BATTERY")}
              className="rounded-[6px] border border-outline-strong bg-surface px-3 py-1 font-medium text-on-surface hover:bg-surface-raised disabled:opacity-50"
            >
              Preset B: EV Battery Crunch
            </button>
            <button
              type="button"
              disabled={analyzing}
              onClick={() => void handlePreset("C_ZERO_BUFFER")}
              className="rounded-[6px] border border-outline-strong bg-surface px-3 py-1 font-medium text-on-surface hover:bg-surface-raised disabled:opacity-50"
            >
              Preset C: Zero-Buffer Stockout
            </button>
          </div>
        </section>
      )}

      {/* Opening Story Header */}
      <section className="rounded-[10px] border border-outline bg-surface p-6">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
          <div className="max-w-2xl">
            <div className="flex flex-wrap items-center gap-2 text-[12px] text-surface-secondary">
              <span className="font-mono font-medium text-primary">{caseDoc.caseId}</span>
              <span aria-hidden="true">•</span>
              <span>Component {inv.componentId}</span>
              <span aria-hidden="true">•</span>
              <span>{caseDoc.title}</span>
            </div>
            <h1 className="mt-2 text-[28px] font-semibold leading-[34px] tracking-tight text-on-surface">
              Five days of inventory. Only {cutoffHours} hours to decide.
            </h1>
            <p className="mt-2 text-[14px] leading-5 text-surface-secondary">
              Electronic Brake Control Unit ({inv.componentId}) — {formatNumberIn(inv.availableInventoryUnits)} units
              on hand at {formatNumberIn(inv.dailyConsumptionUnits)} units/day consumption ({formatNumberIn(coverageHours)}h
              runway).
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <Link
                href={`/cases/${caseDoc.caseId}/evidence-priority`}
                className="inline-flex items-center gap-2 rounded-[6px] bg-primary px-4 py-2 text-[14px] font-medium text-on-primary transition-colors duration-150 hover:bg-primary-hover"
              >
                <span>Review evidence priority</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                href={`/cases/${caseDoc.caseId}/approval`}
                className="inline-flex items-center gap-2 rounded-[6px] border border-outline-strong bg-surface px-4 py-2 text-[14px] font-medium text-on-surface transition-colors duration-150 hover:bg-surface-raised"
              >
                <span>Review verified fallback</span>
              </Link>
              {permissions.canRunAnalysis && (
                <button
                  type="button"
                  disabled={analyzing}
                  onClick={() => void handleAnalyze()}
                  className="inline-flex items-center gap-1.5 rounded-[6px] border border-outline bg-surface-raised px-3 py-2 text-[13px] font-medium text-on-surface hover:bg-outline disabled:opacity-50"
                >
                  <span>{analyzing ? "Analyzing..." : "Run Analysis"}</span>
                </button>
              )}
            </div>
            {portCond && (
              <div className="mt-4 inline-flex flex-wrap items-center gap-2 rounded-[6px] border border-outline bg-canvas/70 px-3 py-1.5 font-mono text-[11px] text-surface-secondary">
                <span className="font-semibold text-[#0F4C5C]">{portCond.portName}</span>
                <span aria-hidden="true">•</span>
                <span>{portCond.windSpeedKmh} km/h wind (gusts {portCond.windGustsKmh} km/h)</span>
                <span aria-hidden="true">•</span>
                <span>{portCond.temperatureC}°C</span>
                <span className="rounded bg-primary-container px-1.5 py-0.5 text-[10px] font-semibold text-[#0F4C5C]">
                  {portCond.source === "OPEN_METEO_LIVE" ? "LIVE OPEN-METEO" : "FALLBACK"}
                </span>
              </div>
            )}
          </div>

          {/* Decision Countdown Instrument */}
          <div
            className={`shrink-0 rounded-[8px] border p-5 lg:min-w-[280px] ${
              countdown.expired || analysis.deadline.status === "DEADLINE_EXPIRED"
                ? "border-critical/40 bg-critical-container"
                : "border-deadline/30 bg-deadline-container"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold uppercase tracking-wider text-on-deadline-container">
                Safe Decision Cutoff
              </span>
              <StatusBadge
                label={countdown.expired ? "EXPIRED" : "ACTIVE SLA"}
                tone={countdown.expired ? "critical" : "deadline"}
                pulseDot
              />
            </div>
            <div
              className={`mt-2 font-mono text-[40px] font-semibold leading-[48px] tracking-tight tabular-nums sm:text-[56px] sm:leading-[64px] ${
                countdown.expired ? "text-critical" : "text-deadline"
              }`}
            >
              {countdown.hoursText}
            </div>
            <p className="mt-1 font-mono text-[13px] text-on-deadline-container tabular-nums">
              Clock {countdown.hmsText} • Fallback: {analysis.deadline.fallbackSupplierId ?? "None"}
            </p>
          </div>
        </div>

        {/* Calibrated Operational Timeline */}
        <div className="mt-6 border-t border-outline pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[14px] font-semibold text-on-surface">
              Calibrated Operational Runway (0h → {coverageHours}h Stockout)
            </h2>
            <span className="font-mono text-[12px] text-surface-secondary tabular-nums">
              Immediate approval arrival: {immediateArrivalHours}h vs Cutoff projection: {fallbackArrivalAtCutoff}h
            </span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-5">
            {[
              { h: "0h", label: "Now", sub: `${formatNumberIn(inv.availableInventoryUnits)} units`, tone: "border-outline bg-surface-raised" },
              { h: `${cutoffHours}h`, label: "Safe decision cutoff", sub: "Latest fallback start", tone: "border-deadline/40 bg-deadline-container" },
              { h: `${approvalEndHours}h`, label: "Approval complete", sub: `${inv.approvalDurationHours}h review window`, tone: "border-outline bg-surface" },
              { h: `${fallbackArrivalAtCutoff}h`, label: "Fallback arrival at cutoff", sub: `${inv.safetyBufferHours}h buffer before 120h`, tone: "border-success/40 bg-success-container" },
              { h: `${coverageHours}h`, label: "Plant stockout", sub: "Line stoppage", tone: "border-critical/30 bg-critical-container" },
            ].map((step) => (
              <div key={step.label} className={`rounded-[6px] border p-3 ${step.tone}`}>
                <div className="font-mono text-[16px] font-semibold text-on-surface tabular-nums">{step.h}</div>
                <div className="mt-0.5 text-[12px] font-medium text-on-surface">{step.label}</div>
                <div className="mt-0.5 text-[11px] text-surface-secondary">{step.sub}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Highest-Value Missing Evidence Callout */}
      {topVoI && (
        <section className="flex flex-col justify-between gap-4 rounded-[8px] border border-deadline/35 bg-surface p-5 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-deadline" aria-hidden="true" />
            <div>
              <p className="text-[12px] font-semibold uppercase tracking-wider text-deadline">
                Highest-Value Missing Evidence
              </p>
              <p className="mt-0.5 text-[15px] font-semibold text-on-surface">
                Verify {topVoI.supplierId} ({topVoI.missingField}) — Expected Net VoI{" "}
                <span className="font-mono tabular-nums">{formatInr(topVoI.netVoI)}</span>
              </p>
              <p className="mt-0.5 text-[13px] text-surface-secondary">
                {topVoI.explanation} (Estimated ETA {topVoI.responseHours}h; acquisition cost{" "}
                {formatInr(topVoI.acquisitionCost)})
              </p>
            </div>
            {portCond && (
              <div className="mt-4 inline-flex flex-wrap items-center gap-2 rounded-[6px] border border-outline bg-canvas/70 px-3 py-1.5 font-mono text-[11px] text-surface-secondary">
                <span className="font-semibold text-[#0F4C5C]">{portCond.portName}</span>
                <span aria-hidden="true">•</span>
                <span>{portCond.windSpeedKmh} km/h wind (gusts {portCond.windGustsKmh} km/h)</span>
                <span aria-hidden="true">•</span>
                <span>{portCond.temperatureC}°C</span>
                <span className="rounded bg-primary-container px-1.5 py-0.5 text-[10px] font-semibold text-[#0F4C5C]">
                  {portCond.source === "OPEN_METEO_LIVE" ? "LIVE OPEN-METEO" : "FALLBACK"}
                </span>
              </div>
            )}
          </div>
          <Link
            href={`/cases/${caseDoc.caseId}/evidence-priority`}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-[6px] bg-primary px-3.5 py-2 text-[13px] font-medium text-on-primary hover:bg-primary-hover"
          >
            <span>Open VoI Desk</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </section>
      )}

      {/* Supplier Comparison Table (Desktop) + Expandable Cards (Mobile) */}
      <section className="rounded-[10px] border border-outline bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-outline px-6 py-4">
          <div>
            <h2 className="text-[18px] font-semibold text-on-surface">Supplier Recovery Comparison</h2>
            <p className="text-[13px] text-surface-secondary">
              Authoritative eligibility and immediate vs. fresh-approval impact projections.
            </p>
          </div>
          {permissions.canWriteSupplier && (
            <button
              type="button"
              onClick={() => {
                setEditingSupplier(undefined);
                setSupplierModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-[6px] border border-outline-strong bg-surface px-3 py-1.5 text-[13px] font-medium text-on-surface hover:bg-surface-raised"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add Supplier</span>
            </button>
          )}
        </div>

        {/* Desktop Table */}
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead>
              <tr className="border-b border-outline bg-surface-raised text-[12px] font-semibold text-surface-secondary">
                <th className="px-5 py-3">Supplier</th>
                <th className="px-4 py-3">Unit Price</th>
                <th className="px-4 py-3">Delivery</th>
                <th className="px-4 py-3">Confirmed Capacity</th>
                <th className="px-4 py-3">Eligibility</th>
                <th className="px-4 py-3">Fresh Approval Loss</th>
                <th className="px-5 py-3 text-right">Next Step</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline">
              {suppliers.map((sup) => {
                const elig = analysis.eligibility.results.find((r) => r.supplierId === sup.id);
                const imp = analysis.impacts.find((i) => i.supplierId === sup.id);
                const isEligible = elig?.status === "ELIGIBLE";
                return (
                  <tr
                    key={sup.id}
                    className="group transition-colors duration-150 hover:bg-surface-raised/70"
                  >
                    <td className="px-5 py-3.5">
                      <div className="font-medium text-on-surface">{sup.name}</div>
                      <div className="font-mono text-[11px] text-surface-muted">{sup.id}</div>
                    </td>
                    <td className="px-4 py-3.5 font-mono tabular-nums whitespace-nowrap">
                      {formatInr(sup.unitPrice)}
                    </td>
                    <td className="px-4 py-3.5 font-mono tabular-nums whitespace-nowrap">
                      {sup.deliveryHours}h
                    </td>
                    <td className="px-4 py-3.5 font-mono tabular-nums whitespace-nowrap">
                      {sup.confirmedCapacityUnits !== null
                        ? `${formatNumberIn(sup.confirmedCapacityUnits)} units`
                        : "Unconfirmed"}
                    </td>
                    <td className="px-4 py-3.5">
                      <StatusBadge label={elig?.status ?? "BLOCKED"} />
                      {(elig?.blockers?.[0] ?? elig?.conditionalReasons?.[0]) && (
                        <p className="mt-1 max-w-[240px] text-[11px] text-surface-secondary">
                          {elig.blockers?.[0] ?? elig.conditionalReasons?.[0]}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3.5 font-mono tabular-nums whitespace-nowrap">
                      {imp ? formatInrCompact(imp.withFreshApproval.totalActualLoss) : "—"}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-2">
                        {permissions.canWriteSupplier && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingSupplier(sup);
                              setSupplierModalOpen(true);
                            }}
                            className="rounded-[4px] border border-outline px-2 py-1 text-[12px] text-surface-secondary hover:bg-surface hover:text-on-surface"
                          >
                            Edit
                          </button>
                        )}
                        <Link
                          href={
                            isEligible
                              ? `/cases/${caseDoc.caseId}/approval`
                              : `/cases/${caseDoc.caseId}/evidence-priority`
                          }
                          className={`inline-flex items-center gap-1 rounded-[6px] px-3 py-1.5 text-[12px] font-medium transition-all duration-150 ${
                            isEligible
                              ? "bg-primary text-on-primary hover:bg-primary-hover"
                              : "border border-outline-strong bg-surface text-on-surface hover:bg-surface-raised"
                          }`}
                        >
                          <span>{isEligible ? "Review Approval" : "Verify Evidence"}</span>
                          <ArrowRight
                            className="h-3.5 w-3.5 translate-x-1 opacity-70 transition-all duration-150 group-hover:translate-x-0 group-hover:opacity-100"
                            aria-hidden="true"
                          />
                        </Link>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Mobile Expandable Summary List */}
        <div className="divide-y divide-outline md:hidden">
          {suppliers.map((sup) => {
            const elig = analysis.eligibility.results.find((r) => r.supplierId === sup.id);
            const imp = analysis.impacts.find((i) => i.supplierId === sup.id);
            const expanded = expandedSupId === sup.id;
            return (
              <div key={sup.id} className="p-4">
                <button
                  type="button"
                  onClick={() => { setExpandedSupId(expanded ? null : sup.id); }}
                  className="flex w-full items-center justify-between text-left"
                >
                  <div>
                    <div className="font-medium text-on-surface">{sup.name}</div>
                    <div className="mt-0.5 flex items-center gap-2 font-mono text-[12px] text-surface-secondary tabular-nums">
                      <span>{formatInr(sup.unitPrice)}/u</span>
                      <span>•</span>
                      <span>{sup.deliveryHours}h</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge label={elig?.status ?? "BLOCKED"} />
                    {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                  </div>
                </button>
                {expanded && (
                  <div className="mt-3 space-y-2 rounded-[6px] border border-outline bg-surface-raised p-3 text-[12px]">
                    <div className="flex justify-between">
                      <span className="text-surface-secondary">Confirmed Capacity</span>
                      <span className="font-mono tabular-nums">
                        {sup.confirmedCapacityUnits !== null
                          ? `${formatNumberIn(sup.confirmedCapacityUnits)} units`
                          : "Unconfirmed"}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-surface-secondary">Projected Total Loss</span>
                      <span className="font-mono tabular-nums">
                        {imp ? formatInr(imp.withFreshApproval.totalActualLoss) : "—"}
                      </span>
                    </div>
                    {(elig?.blockers?.[0] ?? elig?.conditionalReasons?.[0]) && (
                      <p className="text-surface-secondary">
                        {elig.blockers?.[0] ?? elig.conditionalReasons?.[0]}
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <div className="flex items-center gap-2 text-[12px] text-surface-muted">
        <ShieldCheck className="h-4 w-4 text-primary" aria-hidden="true" />
        <span>
          All eligibility, deadline, and financial values are computed deterministically by the backend domain engine.
        </span>
      </div>

      {/* Dynamic Multi-Corridor Weather Telemetry + Multi-SKU BOM Blast-Radius */}
      <BomAndCorridorSection
        caseId={caseDoc.caseId}
        supplierCount={suppliers.length}
        permissions={permissions}
        onReload={onReload}
      />

      <SupplierModal
        open={supplierModalOpen}
        caseId={caseDoc.caseId}
        initial={editingSupplier}
        onClose={() => { setSupplierModalOpen(false); }}
        onSaved={() => void onReload()}
      />
    </div>
  );
}
