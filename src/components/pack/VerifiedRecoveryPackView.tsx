"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileJson,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import type { CaseWorkspaceData } from "@/hooks/useCaseWorkspace";
import type { RolePermissions } from "@/hooks/useAuthSession";
import { api, ApiClientError, type ErpDispatchResult } from "@/lib/api/client";
import type { StoredRecoveryPack } from "@/lib/api/types";
import { formatInr, formatNumberIn } from "@/lib/format";
import { useOperationProgress } from "@/components/ui/OperationProgressProvider";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ToastBanner, type ToastMessage } from "@/components/ui/ToastBanner";

export function VerifiedRecoveryPackView({
  data,
  permissions,
}: {
  data: CaseWorkspaceData;
  permissions: RolePermissions;
}) {
  const { caseDoc, snapshots } = data;
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedReceiptId = searchParams.get("receiptId");
  const { runOperation } = useOperationProgress();

  const [pack, setPack] = useState<StoredRecoveryPack | null>(null);
  const [history, setHistory] = useState<StoredRecoveryPack[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [dispatchOpen, setDispatchOpen] = useState(true);
  const [verifyResult, setVerifyResult] = useState<{
    verified: boolean;
    label: string;
    computedDigest?: string;
  } | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [erpOpen, setErpOpen] = useState(false);
  const [erpDispatching, setErpDispatching] = useState(false);
  const [erpResult, setErpResult] = useState<ErpDispatchResult | null>(null);
  const [erpError, setErpError] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const loadPack = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setVerifyResult(null);
    try {
      if (requestedReceiptId) {
        const [exact, listRes] = await Promise.all([
          api.getRecoveryPack(caseDoc.caseId, requestedReceiptId),
          api.listRecoveryPacks(caseDoc.caseId).catch(() => ({ items: [] as StoredRecoveryPack[] })),
        ]);
        setPack(exact);
        setHistory(listRes.items);
      } else {
        const listRes = await api.listRecoveryPacks(caseDoc.caseId);
        setHistory(listRes.items);
        const activeOrLatest =
          listRes.items.find((p) => !p.pack.isSimulationOnly) ??
          listRes.items[0] ??
          null;
        setPack(activeOrLatest);
      }
    } catch (err) {
      setPack(null);
      setLoadError(
        err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Failed to load recovery pack."
      );
    } finally {
      setLoading(false);
    }
  }, [caseDoc.caseId, requestedReceiptId]);

  useEffect(() => {
    void loadPack();
  }, [loadPack]);

  const handleVerify = async () => {
    if (!pack) return;
    setVerifying(true);
    setToast(null);
    try {
      const res = await runOperation(
        `verify-pack:${pack.receiptId}`,
        "Verifying SHA-256 receipt",
        () => api.verifyRecoveryPack(caseDoc.caseId, pack.receiptId, pack.sha256Digest),
        () => { void handleVerify(); }
      );
      setVerifyResult(res);
    } catch (err) {
      setVerifyResult({
        verified: false,
        label: "Verification unavailable",
      });
      setToast({
        tone: "error",
        text: err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Verification unavailable.",
      });
    } finally {
      setVerifying(false);
    }
  };

  const handleCopy = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      // ignore clipboard restrictions
    }
    setToast({ tone: "success", text: `${label} copied to clipboard.` });
  };

  const handleDownloadDispatchTxt = () => {
    if (!pack) return;
    const content = [
      pack.pack.watermark,
      `Receipt ID: ${pack.receiptId}`,
      `Subject: ${pack.pack.supplierDispatchDraft.subject}`,
      "",
      pack.pack.supplierDispatchDraft.body,
    ].join("\n");
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${pack.receiptId}-dispatch-draft.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadArtifact = async (kind: "pdf" | "json") => {
    if (!pack) return;
    const label = kind === "pdf" ? "Preparing PDF" : "Exporting JSON receipt";
    const endpoint = `/api/v1/cases/${encodeURIComponent(caseDoc.caseId)}/recovery-pack/${encodeURIComponent(pack.receiptId)}/${kind}`;
    try {
      await runOperation(`download-${kind}:${pack.receiptId}`, label, async () => {
        const res = await fetch(endpoint, { credentials: "include" });
        if (!res.ok) {
          throw new Error(`Export failed (${res.status}).`);
        }
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${pack.receiptId}.${kind}`;
        a.click();
        URL.revokeObjectURL(url);
      });
    } catch (err) {
      setToast({
        tone: "error",
        text: err instanceof Error ? err.message : `Failed to export ${kind.toUpperCase()}.`,
      });
    }
  };

  if (loading && !pack) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-64 rounded ps-skeleton" />
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="h-80 rounded-[10px] border border-outline bg-surface p-5 ps-skeleton" />
          <div className="h-80 rounded-[10px] border border-outline bg-surface p-5 ps-skeleton" />
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="space-y-4 rounded-[10px] border border-critical/40 bg-critical-container p-6">
        <div className="flex items-center gap-2 text-critical">
          <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          <h1 className="text-[18px] font-semibold">Unable to Load Recovery Pack</h1>
        </div>
        <p className="font-mono text-[13px] text-on-surface">{loadError}</p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => { void loadPack(); }}
            className="rounded-[6px] bg-primary px-4 py-2 text-[13px] font-medium text-on-primary hover:bg-primary-hover"
          >
            Retry
          </button>
          <Link
            href={`/cases/${caseDoc.caseId}/impact-audit`}
            className="inline-flex items-center gap-1.5 rounded-[6px] border border-outline-strong bg-surface px-4 py-2 text-[13px] font-medium text-on-surface hover:bg-surface-raised"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Open Rescue Planner</span>
          </Link>
        </div>
      </div>
    );
  }

  if (!pack) {
    const needsApproval = caseDoc.state !== "APPROVED" && caseDoc.state !== "EXECUTED";
    return (
      <section className="rounded-[10px] border border-outline bg-surface p-6">
        <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-primary">
          05 VERIFIED RECOVERY PACK
        </p>
        <h1 className="mt-1 text-[24px] font-semibold text-on-surface">
          {needsApproval
            ? "Approval Required Before Authoritative Recovery Pack"
            : "No Recovery Pack Generated Yet"}
        </h1>
        <p className="mt-2 max-w-[620px] text-[14px] text-surface-secondary">
          {needsApproval
            ? `Case ${caseDoc.caseId} is currently ${caseDoc.state}. Approve a rescue plan in Pillar 04 first, or generate a labeled simulation preview.`
            : "Select a split-delivery strategy in the Rescue Planner to generate a server-verified Split PO draft and SHA-256 audit receipt."}
        </p>
        <div className="mt-5">
          <Link
            href={`/cases/${caseDoc.caseId}/impact-audit`}
            className="inline-flex items-center gap-2 rounded-[6px] bg-[#0F4C5C] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#0B3A47]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Open Rescue Planner</span>
          </Link>
        </div>
      </section>
    );
  }

  const p = pack.pack;
  const nonZeroSchedules = p.splitDeliveryPoDraft.schedules.filter((s) => s.quantityUnits > 0);
  const matchedSnap = snapshots.find((s) => s.snapshotId === p.snapshotId) ?? null;
  const isSuperseded =
    (matchedSnap !== null && matchedSnap.status === "INVALIDATED") ||
    (history.length > 0 && history[0]?.receiptId !== pack.receiptId && !p.isSimulationOnly);
  const isSimulation = p.isSimulationOnly;

  return (
    <div className={`space-y-6 transition-opacity duration-150 ${loading ? "opacity-70" : "opacity-100"}`}>
      <ToastBanner message={toast} onDismiss={() => { setToast(null); }} />

      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-outline pb-4">
        <div>
          <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-primary">
            05 VERIFIED RECOVERY PACK • TAMPER-EVIDENT AUDIT RECEIPT
          </p>
          <h1 className="mt-1 text-[26px] font-semibold leading-[32px] text-on-surface">
            Split Delivery PO Draft &amp; Audit Receipt
          </h1>
          <p className="mt-1 font-mono text-[12px] text-surface-secondary">
            {caseDoc.caseId} • Receipt {pack.receiptId} • Case State: {caseDoc.state}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {history.length > 1 && (
            <div className="flex items-center gap-1.5">
              <label htmlFor="receipt-history-select" className="text-[12px] text-surface-secondary">
                Receipt:
              </label>
              <select
                id="receipt-history-select"
                value={pack.receiptId}
                onChange={(e) => {
                  router.push(
                    `/cases/${encodeURIComponent(caseDoc.caseId)}/recovery-pack?receiptId=${encodeURIComponent(e.target.value)}`
                  );
                }}
                className="rounded-[6px] border border-outline-strong bg-surface px-2.5 py-1.5 font-mono text-[12px] text-on-surface"
              >
                {history.map((item) => (
                  <option key={item.receiptId} value={item.receiptId}>
                    {item.receiptId} {item.pack.isSimulationOnly ? "(Preview)" : "(Recorded)"}
                  </option>
                ))}
              </select>
            </div>
          )}

          <Link
            href={`/cases/${caseDoc.caseId}/impact-audit`}
            className="inline-flex items-center gap-1.5 rounded-[6px] border border-outline-strong bg-surface px-3 py-1.5 text-[12px] font-medium text-on-surface hover:bg-surface-raised"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to Rescue Planner</span>
          </Link>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:items-start">
        {/* Left Panel: 01 Split Delivery PO Draft & Financial Justification */}
        <section
          aria-label="Split Delivery PO Draft and Financial Justification"
          className="order-1 rounded-[10px] border border-outline bg-surface p-5 shadow-[0_1px_3px_rgba(24,45,48,0.04)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline pb-3">
            <div className="flex items-center gap-2">
              <span className="font-mono text-[11px] font-semibold text-primary">01</span>
              <h2 className="text-[16px] font-semibold text-on-surface">
                Split Delivery PO Draft &amp; Financial Justification
              </h2>
            </div>
            <StatusBadge
              label={isSimulation ? "SIMULATION PREVIEW" : "DRAFT ONLY"}
              tone={isSimulation ? "info" : "deadline"}
            />
          </div>

          {/* Draft-only warning banner */}
          <div
            className={`mt-3 flex flex-wrap items-center gap-2 rounded-[6px] border px-3 py-2 font-mono text-[11px] font-semibold ${
              isSimulation
                ? "border-info/40 bg-[#F0F7FF] text-info"
                : "border-[#D95D39]/40 bg-[#FFF1E6] text-[#C14D17]"
            }`}
          >
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              {p.watermark} • NO REAL PO SENT • {pack.receiptId}
            </span>
          </div>

          {/* PO Split Schedule Table */}
          <div className="mt-4 overflow-x-auto rounded-[8px] border border-outline">
            <table className="w-full text-left text-[12px]">
              <thead className="border-b border-outline bg-canvas text-[11px] uppercase tracking-wider text-surface-muted">
                <tr>
                  <th className="px-3 py-2 font-semibold">PO Split Schedule</th>
                  <th className="px-3 py-2 text-right font-semibold">Total Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline">
                {nonZeroSchedules.map((sch) => (
                  <tr key={sch.scheduleId}>
                    <td className="px-3 py-2.5">
                      <p className="font-semibold text-on-surface">{sch.label}</p>
                      <p className="font-mono text-[11px] text-surface-secondary tabular-nums">
                        {formatNumberIn(sch.quantityUnits)} units • {formatInr(sch.unitPrice)}/u • ETA{" "}
                        {sch.arrivalHours.endsWith("h") ? sch.arrivalHours : `${sch.arrivalHours}h`}
                      </p>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-semibold text-on-surface tabular-nums">
                      {formatInr(sch.subtotal)}
                    </td>
                  </tr>
                ))}
                {Number(p.financialJustification.freightPremiumCost) > 0 && (
                  <tr>
                    <td className="px-3 py-2 text-surface-secondary">Incremental Freight Premium</td>
                    <td className="px-3 py-2 text-right font-mono font-medium tabular-nums">
                      {formatInr(p.financialJustification.freightPremiumCost)}
                    </td>
                  </tr>
                )}
              </tbody>
              <tfoot className="border-t border-outline bg-canvas">
                <tr>
                  <td className="px-3 py-2.5 font-semibold text-on-surface">
                    Total ({formatNumberIn(p.splitDeliveryPoDraft.totalQuantityUnits)} units)
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-[14px] font-bold text-on-surface tabular-nums">
                    {formatInr(p.splitDeliveryPoDraft.totalAmount)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          {/* Three Key Justification Metrics */}
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-[8px] border border-outline bg-canvas p-3">
              <div className="font-mono text-[18px] font-bold text-on-surface tabular-nums">
                {formatInr(p.financialJustification.projectedSavingsVsDelay)}
              </div>
              <div className="mt-0.5 text-[11px] text-surface-secondary">Projected Savings vs Delay</div>
            </div>
            <div className="rounded-[8px] border border-outline bg-canvas p-3">
              <div className="font-mono text-[18px] font-bold text-on-surface tabular-nums">
                {p.financialJustification.downtimeAvoidedHours} Hours
              </div>
              <div className="mt-0.5 text-[11px] text-surface-secondary">Downtime Avoided</div>
            </div>
            <div className="rounded-[8px] border border-outline bg-canvas p-3">
              <div className="font-mono text-[18px] font-bold text-on-surface tabular-nums">
                {p.financialJustification.expeditedQuantityReductionPct.endsWith("%")
                  ? p.financialJustification.expeditedQuantityReductionPct
                  : `${p.financialJustification.expeditedQuantityReductionPct}%`}
              </div>
              <div className="mt-0.5 text-[11px] text-surface-secondary">Expedited Qty Reduction</div>
            </div>
          </div>

          {/* Expandable Supplier Dispatch Draft */}
          <div className="mt-4 rounded-[8px] border border-outline bg-canvas">
            <button
              type="button"
              onClick={() => { setDispatchOpen((o) => !o); }}
              aria-expanded={dispatchOpen}
              className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-[12px] font-semibold text-on-surface hover:bg-surface-raised"
            >
              <span>Supplier Dispatch Email Draft ({p.supplierId} • Draft Only)</span>
              {dispatchOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>
            {dispatchOpen && (
              <div className="space-y-2 border-t border-outline px-3.5 py-3">
                <p className="font-mono text-[11px] text-surface-secondary">
                  Subject: {p.supplierDispatchDraft.subject}
                </p>
                <p className="whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-on-surface">
                  {p.supplierDispatchDraft.body}
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      void handleCopy(
                        `${p.supplierDispatchDraft.subject}\n\n${p.supplierDispatchDraft.body}`,
                        "Dispatch draft"
                      );
                    }}
                    className="inline-flex items-center gap-1.5 rounded border border-outline-strong bg-surface px-2.5 py-1 text-[11px] font-medium hover:bg-surface-raised"
                  >
                    <Copy className="h-3 w-3" aria-hidden="true" />
                    <span>Copy Draft</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadDispatchTxt}
                    className="inline-flex items-center gap-1.5 rounded border border-outline bg-surface px-2.5 py-1 text-[11px] font-medium hover:bg-surface-raised"
                  >
                    <Download className="h-3 w-3" aria-hidden="true" />
                    <span>Download (.txt)</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Right Panel: 02 Tamper-Evident Audit Receipt & Integrity Verification */}
        <section
          aria-label="Tamper-Evident Audit Receipt and Integrity Verification"
          className="order-2 rounded-[10px] border border-outline bg-surface p-5 shadow-[0_1px_3px_rgba(24,45,48,0.04)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline pb-3">
            <div className="flex items-center gap-2">
              <span className="font-mono text-[11px] font-semibold text-primary">02</span>
              <h2 className="text-[16px] font-semibold text-on-surface">
                Tamper-Evident Audit Receipt &amp; Integrity Verification
              </h2>
            </div>
            <span className="rounded border border-outline bg-canvas px-2 py-0.5 font-mono text-[10px] font-semibold text-surface-secondary">
              [SHA-256 RECEIPT]
            </span>
          </div>

          <dl className="mt-4 space-y-2 rounded-[8px] border border-outline bg-canvas p-3.5 text-[12px]">
            <div className="flex flex-wrap justify-between gap-2">
              <dt className="text-surface-secondary">Receipt ID:</dt>
              <dd className="font-mono font-semibold text-on-surface">{pack.receiptId}</dd>
            </div>
            <div className="flex flex-wrap justify-between gap-2">
              <dt className="text-surface-secondary">Authorized Approver:</dt>
              <dd className="font-medium text-on-surface">
                {matchedSnap?.approverId ?? "Not yet approved (Simulation)"}
                {matchedSnap?.approverRole ? ` (${matchedSnap.approverRole})` : ""}
              </dd>
            </div>
            <div className="flex flex-wrap justify-between gap-2">
              <dt className="text-surface-secondary">Supplier &amp; Strategy:</dt>
              <dd className="font-mono text-on-surface">
                {p.supplierId} • {matchedSnap?.approvedStrategy ?? p.splitDeliveryPoDraft.status}
              </dd>
            </div>
            <div className="flex flex-wrap justify-between gap-2">
              <dt className="text-surface-secondary">Approval Snapshot:</dt>
              <dd className="font-mono text-on-surface">
                {p.snapshotId ?? "None"}
              </dd>
            </div>
            <div className="flex flex-wrap justify-between gap-2">
              <dt className="text-surface-secondary">Policy / Approval Version:</dt>
              <dd className="font-mono text-on-surface">
                {p.policyVersion} / v{p.approvalVersion ?? "0"}
              </dd>
            </div>
            <div className="flex flex-wrap justify-between gap-2">
              <dt className="text-surface-secondary">Evidence References:</dt>
              <dd className="font-mono text-on-surface">
                {matchedSnap?.referencedEvidence.length ?? 0} verified ref(s)
              </dd>
            </div>
            <div className="flex flex-wrap justify-between gap-2">
              <dt className="text-surface-secondary">Generated (UTC):</dt>
              <dd className="font-mono text-on-surface">{p.generatedAtIso}</dd>
            </div>
          </dl>

          {/* Integrity Verification Status (never green before real verify call!) */}
          <div
            className={`mt-4 rounded-[8px] border p-3.5 ${
              verifyResult?.verified && !isSuperseded
                ? "border-[#15803D]/40 bg-[#ECFDF5] text-[#15803D]"
                : verifyResult && !verifyResult.verified
                  ? "border-[#B91C1C]/40 bg-[#FEF2F2] text-[#B91C1C]"
                  : isSuperseded
                    ? "border-[#D95D39]/40 bg-[#FFF1E6] text-[#C14D17]"
                    : "border-outline bg-surface-raised text-on-surface"
            }`}
          >
            <div className="flex items-start gap-2.5">
              {verifyResult?.verified && !isSuperseded ? (
                <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              ) : (
                <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              )}
              <div className="min-w-0">
                <p className="font-mono text-[12px] font-semibold uppercase tracking-wide">
                  {verifyResult
                    ? verifyResult.label
                    : isSuperseded
                      ? "Historical / Superseded"
                      : "Awaiting Verification"}
                </p>
                <p className="mt-0.5 text-[12px] opacity-90">
                  {verifyResult?.verified && !isSuperseded
                    ? "Canonical SHA-256 digest matches the server-stored receipt."
                    : verifyResult && !verifyResult.verified
                      ? "Stored receipt verification failed or receipt state changed."
                      : isSuperseded
                        ? "This historical receipt was superseded by a newer pack or invalidated approval."
                        : "Click Verify Integrity to recompute and compare the canonical SHA-256 digest server-side."}
                </p>
              </div>
            </div>
          </div>

          {/* Full Copyable Canonical SHA-256 Digest */}
          <div className="mt-4 rounded-[8px] border border-outline bg-canvas p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-surface-muted">
                SHA-256 AUDIT DIGEST
              </span>
              <button
                type="button"
                onClick={() => { void handleCopy(pack.sha256Digest, "SHA-256 digest"); }}
                className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-primary hover:underline"
              >
                <Copy className="h-3 w-3" aria-hidden="true" />
                <span>Copy</span>
              </button>
            </div>
            <p className="mt-1 break-all font-mono text-[11px] text-on-surface select-all">
              {pack.sha256Digest}
            </p>
          </div>

          {/* Action Buttons: Full-width Download PDF Pack, then Export JSON Receipt + Verify Integrity */}
          <div className="mt-4 space-y-2.5">
            <button
              type="button"
              onClick={() => { void handleDownloadArtifact("pdf"); }}
              className="flex w-full items-center justify-center gap-2 rounded-[6px] bg-[#0F4C5C] px-4 py-2.5 text-[13px] font-semibold text-white hover:bg-[#0B3A47]"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Download PDF Pack</span>
            </button>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => { void handleDownloadArtifact("json"); }}
                className="inline-flex items-center justify-center gap-1.5 rounded-[6px] border border-outline-strong bg-surface px-3 py-2 text-[12px] font-medium text-on-surface hover:bg-surface-raised"
              >
                <FileJson className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Export JSON Receipt</span>
              </button>
              <button
                type="button"
                disabled={verifying}
                onClick={() => { void handleVerify(); }}
                className="inline-flex items-center justify-center gap-1.5 rounded-[6px] border border-outline-strong bg-surface px-3 py-2 text-[12px] font-medium text-on-surface hover:bg-surface-raised disabled:opacity-50"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                <span>{verifying ? "Verifying..." : "Verify Integrity"}</span>
              </button>
            </div>
          </div>

          {/* Collapsible ERP Sandbox Integration */}
          <div className="mt-4 rounded-[8px] border border-outline bg-canvas">
            <button
              type="button"
              onClick={() => {
                const next = !erpOpen;
                setErpOpen(next);
                if (next && !erpResult) {
                  void api.listErpDispatches(caseDoc.caseId).then((items) => {
                    if (items[0]) setErpResult(items[0]);
                  }).catch(() => {});
                }
              }}
              aria-expanded={erpOpen}
              className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-[12px] font-semibold text-on-surface hover:bg-surface-raised"
            >
              <span>ERP Sandbox Integration</span>
              {erpOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>
            {erpOpen && (
              <div className="space-y-3 border-t border-outline px-3.5 py-3 text-[12px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="rounded bg-[#FFF1E6] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#C14D17]">
                    ERP SANDBOX — SIMULATED PROCUREMENT
                  </span>
                  <span className="font-mono text-[11px] text-surface-secondary">
                    {erpResult ? erpResult.destinationName : "Server-configured sandbox"}
                  </span>
                </div>

                <div className="rounded border border-outline bg-surface p-2.5 font-mono text-[11px] text-on-surface">
                  <div>
                    Split PO Payload: {p.supplierId} · {formatNumberIn(p.splitDeliveryPoDraft.totalQuantityUnits)} units ·{" "}
                    {formatInr(p.splitDeliveryPoDraft.totalAmount)} ({p.splitDeliveryPoDraft.schedules.length} schedule(s))
                  </div>
                </div>

                {erpError && (
                  <p role="alert" className="rounded border border-critical/40 bg-critical-container px-2.5 py-1.5 text-[11px] text-critical">
                    {erpError}
                  </p>
                )}

                {erpResult && (
                  <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 rounded border border-outline bg-surface p-2.5 text-[11px]">
                    <div>
                      <dt className="text-surface-secondary">HTTP Status</dt>
                      <dd className="font-mono font-semibold text-on-surface">
                        {erpResult.httpStatus} ({erpResult.status})
                      </dd>
                    </div>
                    <div>
                      <dt className="text-surface-secondary">Latency</dt>
                      <dd className="font-mono font-semibold text-on-surface">{erpResult.latencyMs}ms</dd>
                    </div>
                    <div>
                      <dt className="text-surface-secondary">Dispatch Ref ID</dt>
                      <dd className="font-mono text-on-surface">{erpResult.acknowledgementRef}</dd>
                    </div>
                    <div>
                      <dt className="text-surface-secondary">Timestamp</dt>
                      <dd className="font-mono text-on-surface">{erpResult.createdAtIso}</dd>
                    </div>
                  </dl>
                )}

                <button
                  type="button"
                  disabled={!permissions.canExecute || erpDispatching || isSuperseded}
                  onClick={() => {
                    setErpError(null);
                    setErpDispatching(true);
                    void runOperation("erp-dispatch", "Dispatching signed payload to ERP sandbox", async () => {
                      const res = await api.dispatchRecoveryPack(caseDoc.caseId, {
                        receiptId: pack.receiptId,
                      });
                      setErpResult(res);
                      setToast({
                        tone: "success",
                        text: `${res.deduplicated ? "ERP sandbox receipt reused (idempotent)" : "ERP sandbox acknowledged"}: ${res.acknowledgementRef} · HTTP ${res.httpStatus} (${res.latencyMs}ms)`,
                      });
                    })
                      .catch((err: unknown) => {
                        setErpError(err instanceof Error ? err.message : "ERP sandbox dispatch failed.");
                      })
                      .finally(() => {
                        setErpDispatching(false);
                      });
                  }}
                  className="inline-flex items-center justify-center gap-1.5 rounded-[6px] border border-outline-strong bg-surface px-3 py-1.5 text-[12px] font-medium text-on-surface hover:bg-surface-raised disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span>
                    {erpDispatching
                      ? "Dispatching..."
                      : erpError
                        ? "Retry Signed Payload"
                        : "Dispatch Signed Payload"}
                  </span>
                </button>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
