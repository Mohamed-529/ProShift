"use client";

import { useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Play,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import type { CaseWorkspaceData } from "@/hooks/useCaseWorkspace";
import type { RolePermissions } from "@/hooks/useAuthSession";
import { api, ApiClientError } from "@/lib/api/client";
import { formatInr, formatNumberIn, formatTimestampShort } from "@/lib/format";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { OdometerNumber } from "@/components/ui/OdometerNumber";
import { MultiSupplierOptimizerSection } from "@/components/impact/MultiSupplierOptimizerSection";
import { RescuePlannerSection } from "@/components/impact/RescuePlannerSection";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ToastBanner, type ToastMessage } from "@/components/ui/ToastBanner";

export function ImpactAuditView({
  data,
  permissions,
  simulationTimestampIso,
  simElapsedHours,
  onReload,
}: {
  data: CaseWorkspaceData;
  permissions: RolePermissions;
  simulationTimestampIso?: string | undefined;
  simElapsedHours: number;
  onReload: () => Promise<void>;
}) {
  const { caseDoc, suppliers, analysis, snapshots, auditEvents } = data;
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [busy, setBusy] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [dialogMode, setDialogMode] = useState<"approve" | "execute" | null>(null);

  const eligibleSuppliers = suppliers.filter((s) =>
    analysis.eligibility.results.some((r) => r.supplierId === s.id && r.status === "ELIGIBLE")
  );
  const [selectedSupId, setSelectedSupId] = useState<string>(
    analysis.recommendedSupplierId ?? eligibleSuppliers[0]?.id ?? "SUP-B"
  );

  const invalidatedSnap = snapshots.find((s) => s.status === "INVALIDATED") ?? null;
  const activeSnap = snapshots.find((s) => s.status === "ACTIVE") ?? null;
  const focusImpact =
    analysis.impacts.find((i) => i.supplierId === selectedSupId) ?? analysis.impacts[0];

  const immediateDowntimeCost = Number(focusImpact?.immediate.downtimeCost ?? 0);
  const immediateDowntimeHours = Number(focusImpact?.immediate.downtimeHours ?? 0);
  const coverageHours = Number(analysis.inventoryRunway.coverageHours);

  const handleReanalyze = async () => {
    setBusy(true);
    setToast(null);
    try {
      await api.analyzeCase(caseDoc.caseId, {
        ...(simulationTimestampIso ? { currentTimestampIso: simulationTimestampIso } : {}),
        elapsedHours: simElapsedHours,
      });
      await onReload();
      setToast({ tone: "success", text: "Options reanalyzed with latest verified supplier commitments." });
    } catch (err) {
      setToast({
        tone: "error",
        text: err instanceof ApiClientError ? err.message : "Reanalysis failed.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirm = async (reason: string) => {
    setBusy(true);
    setToast(null);
    try {
      if (dialogMode === "approve") {
        let ver = caseDoc.version;
        if (
          caseDoc.state === "DRAFT" ||
          caseDoc.state === "INVESTIGATING" ||
          caseDoc.state === "INVALIDATED_REOPENED"
        ) {
          const an = await api.analyzeCase(caseDoc.caseId, {
            ...(simulationTimestampIso ? { currentTimestampIso: simulationTimestampIso } : {}),
            elapsedHours: simElapsedHours,
          });
          ver = an.caseVersion;
        }
        await api.approveCase(caseDoc.caseId, {
          supplierId: selectedSupId,
          expectedVersion: ver,
          reason,
          elapsedHours: simElapsedHours,
          ...(simulationTimestampIso ? { timestampIso: simulationTimestampIso } : {}),
          idempotencyKey: `ui-reapprove-${caseDoc.caseId}-v${ver}-${selectedSupId}`,
        });
        setToast({ tone: "success", text: `Fresh approval recorded for ${selectedSupId}.` });
      } else if (dialogMode === "execute") {
        await api.executeCase(caseDoc.caseId, {
          expectedVersion: caseDoc.version,
          reason,
          ...(simulationTimestampIso ? { timestampIso: simulationTimestampIso } : {}),
          idempotencyKey: `ui-exec-${caseDoc.caseId}-v${caseDoc.version}`,
        });
        setToast({
          tone: "success",
          text: "Simulated procurement execution completed (simulatedExecutionOnly: true).",
        });
      }
      setDialogMode(null);
      await onReload();
    } catch (err) {
      setToast({
        tone: "error",
        text: err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Action failed.",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <ToastBanner message={toast} onDismiss={() => { setToast(null); }} />

      {/* Financial Storytelling Climax */}
      <section className="rounded-[10px] border border-outline bg-surface p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="font-mono text-[12px] text-critical">FINANCIAL IMPACT & RECOVERY LOOP</p>
            <h1 className="mt-1 text-[28px] font-semibold leading-[34px] text-on-surface">
              One supplier update changed a ₹32.5 lakh decision.
            </h1>
          </div>
          <StatusBadge label={caseDoc.state} />
        </div>

        <div className="mt-6 grid gap-4 md:grid-cols-2">
          <div className="rounded-[8px] border border-critical/30 bg-critical-container p-5">
            <div className="text-[12px] font-semibold uppercase tracking-wider text-on-critical-container">
              Additional Projected Downtime Cost
            </div>
            <div className="mt-2 text-[36px] font-semibold leading-[42px] text-critical sm:text-[40px]">
              <OdometerNumber value={immediateDowntimeCost} isCurrency />
            </div>
            <p className="mt-1 text-[13px] text-on-critical-container">
              Projected operational loss from revised delivery commitment (not realized savings).
            </p>
          </div>

          <div className="rounded-[8px] border border-outline bg-surface-raised p-5">
            <div className="text-[12px] font-semibold uppercase tracking-wider text-surface-secondary">
              Projected Production Interruption
            </div>
            <div className="mt-2 font-mono text-[36px] font-semibold leading-[42px] text-on-surface tabular-nums sm:text-[40px]">
              <OdometerNumber value={immediateDowntimeHours} isCurrency={false} suffix=" hours" />
            </div>
            <p className="mt-1 font-mono text-[13px] text-surface-secondary tabular-nums">
              Shortage: {formatNumberIn(focusImpact?.immediate.shortageUnits ?? 0)} whole units • Revenue exposure:{" "}
              {focusImpact ? formatInr(focusImpact.immediate.revenueExposure) : "—"}
            </p>
          </div>
        </div>

        {/* Three Separate Projections */}
        <div className="mt-6 grid gap-4 md:grid-cols-3">
          <div className="rounded-[8px] border border-outline bg-surface p-4">
            <div className="text-[12px] font-semibold text-surface-secondary">
              1. Original Approval
            </div>
            {invalidatedSnap ? (
              <div className="mt-2 space-y-1 font-mono text-[13px] tabular-nums">
                <div>Purchase: {formatInr(invalidatedSnap.financialSnapshot.procurementCost)}</div>
                <div>Arrival: {invalidatedSnap.financialSnapshot.arrivalHours}h</div>
                <div>Downtime: {invalidatedSnap.financialSnapshot.downtimeHours}h</div>
              </div>
            ) : (
              <p className="mt-2 text-[13px] text-surface-muted">No invalidated prior snapshot yet.</p>
            )}
          </div>

          <div className="rounded-[8px] border border-critical/35 bg-surface p-4">
            <div className="text-[12px] font-semibold text-critical">
              2. Revised Immediate Projection
            </div>
            {focusImpact && (
              <div className="mt-2 space-y-1 font-mono text-[13px] tabular-nums">
                <div>Arrival: {focusImpact.immediate.arrivalHours}h • Downtime: {focusImpact.immediate.downtimeHours}h</div>
                <div>Purchase: {formatInr(focusImpact.immediate.procurementCost)}</div>
                <div>Downtime cost: {formatInr(focusImpact.immediate.downtimeCost)}</div>
                <div className="font-semibold">Total actual loss: {formatInr(focusImpact.immediate.totalActualLoss)}</div>
              </div>
            )}
          </div>

          <div className="rounded-[8px] border border-primary/35 bg-surface p-4">
            <div className="text-[12px] font-semibold text-primary">
              3. Fresh Approval Projection
            </div>
            {focusImpact && (
              <div className="mt-2 space-y-1 font-mono text-[13px] tabular-nums">
                <div>Arrival: {focusImpact.withFreshApproval.arrivalHours}h • Downtime: {focusImpact.withFreshApproval.downtimeHours}h</div>
                <div>Downtime cost: {formatInr(focusImpact.withFreshApproval.downtimeCost)}</div>
                <div className="font-semibold">Total actual loss: {formatInr(focusImpact.withFreshApproval.totalActualLoss)}</div>
              </div>
            )}
          </div>
        </div>

        {/* Comparison Timeline with Crimson Hatching */}
        {focusImpact && (
          <div className="mt-6 border-t border-outline pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
              <span className="font-semibold text-on-surface">
                Exposure Window: Inventory Depletion ({coverageHours}h) → Revised Arrival ({focusImpact.immediate.arrivalHours}h)
              </span>
              <span className="font-mono text-critical tabular-nums">
                {focusImpact.immediate.downtimeHours}h unserved line exposure
              </span>
            </div>
            <div className="mt-2 flex h-7 w-full overflow-hidden rounded-[6px] border border-outline bg-surface-raised">
              <div
                style={{ width: `${Math.min(100, (coverageHours / Math.max(coverageHours, Number(focusImpact.immediate.arrivalHours))) * 100)}%` }}
                className="flex items-center justify-center bg-success-container px-2 font-mono text-[11px] font-medium text-on-success-container"
              >
                0h–{coverageHours}h Runway
              </div>
              {immediateDowntimeHours > 0 && (
                <div className="ps-crimson-hatch flex flex-1 items-center justify-center border-l border-critical/40 px-2 font-mono text-[11px] font-semibold text-critical">
                  {immediateDowntimeHours}h Exposure
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Pillar 4 & 5: Rescue Planner + Verified Recovery Pack */}
      <RescuePlannerSection
        data={data}
        permissions={permissions}
        selectedSupId={selectedSupId}
        simElapsedHours={simElapsedHours}
        onReload={onReload}
      />

      {/* Dynamic N-Supplier Capacity, MOQ & Landed-Cost Split Optimizer */}
      <MultiSupplierOptimizerSection
        caseId={caseDoc.caseId}
        supplierCount={suppliers.length}
      />

      {/* Recovery Loop Actions */}
      <section className="rounded-[10px] border border-outline bg-surface p-6">
        <h2 className="text-[18px] font-semibold text-on-surface">Complete Recovery & Execution Loop</h2>
        <p className="mt-1 text-[13px] text-surface-secondary">
          Deadline status: <span className="font-mono">{analysis.deadline.status}</span> —{" "}
          {analysis.deadline.reason}
        </p>

        <div className="mt-4 flex flex-wrap items-end gap-3">
          {permissions.canRunAnalysis && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleReanalyze()}
              className="inline-flex items-center gap-2 rounded-[6px] border border-outline-strong bg-surface px-4 py-2 text-[13px] font-medium text-on-surface hover:bg-surface-raised disabled:opacity-50"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>Reanalyze Options</span>
            </button>
          )}

          <div>
            <label htmlFor="impact-sup-select" className="block text-[11px] font-medium text-surface-muted">
              Eligible Recovery Supplier
            </label>
            <select
              id="impact-sup-select"
              value={selectedSupId}
              onChange={(e) => { setSelectedSupId(e.target.value); }}
              className="mt-1 rounded-[6px] border border-outline-strong bg-surface px-3 py-2 text-[13px]"
            >
              {eligibleSuppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.id})
                </option>
              ))}
            </select>
          </div>

          {permissions.canApprove && (
            <button
              type="button"
              disabled={busy || eligibleSuppliers.length === 0 || caseDoc.state === "APPROVED" || caseDoc.state === "EXECUTED"}
              onClick={() => { setDialogMode("approve"); }}
              className="inline-flex items-center gap-2 rounded-[6px] bg-primary px-4 py-2 text-[13px] font-medium text-on-primary hover:bg-primary-hover disabled:opacity-45"
            >
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              <span>Fresh Human Approval</span>
            </button>
          )}

          {permissions.canExecute && (
            <button
              type="button"
              disabled={busy || caseDoc.state !== "APPROVED" || !activeSnap}
              onClick={() => { setDialogMode("execute"); }}
              className="inline-flex items-center gap-2 rounded-[6px] border border-primary bg-primary-container px-4 py-2 text-[13px] font-medium text-on-primary-container hover:bg-primary hover:text-on-primary disabled:opacity-45"
            >
              <Play className="h-4 w-4" aria-hidden="true" />
              <span>Simulate Execution</span>
            </button>
          )}
        </div>
      </section>

      {/* Expandable Approval History Comparison */}
      <section className="rounded-[10px] border border-outline bg-surface">
        <button
          type="button"
          onClick={() => { setHistoryOpen(!historyOpen); }}
          aria-expanded={historyOpen}
          className="flex w-full items-center justify-between px-6 py-4 text-left"
        >
          <div>
            <h2 className="text-[16px] font-semibold text-on-surface">
              Approval Snapshot History ({snapshots.length})
            </h2>
            <p className="text-[12px] text-surface-secondary">
              Compare invalidated and current snapshots with referenced evidence versions.
            </p>
          </div>
          {historyOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>
        {historyOpen && (
          <div className="divide-y divide-outline border-t border-outline px-6 py-2">
            {snapshots.map((s) => (
              <div key={s.snapshotId} className="py-3 text-[13px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-on-surface">{s.snapshotId}</span>
                  <StatusBadge label={s.status} />
                </div>
                <div className="mt-1 font-mono text-[12px] text-surface-secondary tabular-nums">
                  {s.approvedSupplierId} • {formatInr(s.financialSnapshot.totalActualLoss)} •{" "}
                  {s.financialSnapshot.arrivalHours}h arrival • {formatTimestampShort(s.approvedAtIso)}
                </div>
                <div className="mt-1 text-[12px] text-surface-muted">
                  Evidence: {s.referencedEvidence.map((e) => `${e.id}(v${e.version})`).join(", ")}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Audit Timeline */}
      <section className="rounded-[10px] border border-outline bg-surface p-6">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-primary" aria-hidden="true" />
          <h2 className="text-[18px] font-semibold text-on-surface">
            Audit Trail ({auditEvents.length} events)
          </h2>
        </div>

        <div className="mt-4 space-y-2.5">
          {auditEvents.map((ev, idx) => (
            <div
              key={ev.eventId}
              style={{ animationDelay: `${Math.min(idx, 10) * 35}ms` }}
              className="ps-reveal-item rounded-[8px] border border-outline bg-surface-raised/50 p-3.5 text-[13px]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[12px] font-semibold text-primary">{ev.eventId}</span>
                  <span className="font-medium text-on-surface">{ev.action}</span>
                  <span className="font-mono text-[11px] text-surface-muted">
                    {ev.fromState ?? "START"} → {ev.toState} (v{ev.version})
                  </span>
                </div>
                <span className="font-mono text-[11px] text-surface-muted">
                  {formatTimestampShort(ev.timestampIso)}
                </span>
              </div>
              <p className="mt-1 text-[13px] text-surface-secondary">{ev.reason}</p>
              <div className="mt-1 font-mono text-[11px] text-surface-muted">
                Actor: {ev.actorId} ({ev.actorRole})
                {ev.evidenceIds.length > 0 ? ` • Evidence: ${ev.evidenceIds.join(", ")}` : ""}
              </div>
            </div>
          ))}
        </div>
      </section>

      <ConfirmDialog
        open={dialogMode !== null}
        title={dialogMode === "execute" ? "Confirm Simulated Execution" : `Confirm Fresh Approval (${selectedSupId})`}
        description={
          dialogMode === "execute"
            ? "Simulated procurement execution only — no external PO, payment, or supplier communication is sent."
            : `Approve ${selectedSupId} using latest verified evidence at case version v${caseDoc.version}.`
        }
        confirmLabel={dialogMode === "execute" ? "Execute Simulated PO" : "Approve Recovery Plan"}
        defaultReason={
          dialogMode === "execute"
            ? "Authorized simulated execution after fresh reapproval"
            : `Fresh approval of ${selectedSupId} with latest verified evidence`
        }
        submitting={busy}
        onConfirm={(r) => void handleConfirm(r)}
        onCancel={() => { setDialogMode(null); }}
      />
    </div>
  );
}
