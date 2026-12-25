"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, Copy, FileText, Info } from "lucide-react";
import type { CaseWorkspaceData } from "@/hooks/useCaseWorkspace";
import type { RolePermissions } from "@/hooks/useAuthSession";
import { api, ApiClientError } from "@/lib/api/client";
import type { EvidenceRequestDraft } from "@/lib/api/types";
import { formatInr, formatTimestampShort } from "@/lib/format";
import { useOperationProgress } from "@/components/ui/OperationProgressProvider";
import { Drawer } from "@/components/ui/Drawer";
import { SupplierQuotePortalSection } from "@/components/evidence/SupplierQuotePortalSection";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ToastBanner, type ToastMessage } from "@/components/ui/ToastBanner";

export function EvidencePriorityView({
  data,
  permissions,
}: {
  data: CaseWorkspaceData;
  permissions: RolePermissions;
}) {
  const { analysis, caseDoc, suppliers } = data;
  const ranked = analysis.voi.rankedRequests;
  const { runOperation } = useOperationProgress();

  const [selectedId, setSelectedId] = useState<string>(ranked[0]?.requestId ?? "");
  const [lang, setLang] = useState<"EN" | "TA">("EN");
  const [inspectPayoff, setInspectPayoff] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [draftState, setDraftState] = useState<"MISSING" | "DRAFTING" | "READY" | "COPIED">("MISSING");
  const [draft, setDraft] = useState<EvidenceRequestDraft | null>(null);
  const [draftBody, setDraftBody] = useState("");
  const [toast, setToast] = useState<ToastMessage | null>(null);

  useEffect(() => {
    if (!ranked.some((r) => r.requestId === selectedId)) {
      setSelectedId(ranked[0]?.requestId ?? "");
    }
  }, [ranked, selectedId]);

  const selectedReq = useMemo(
    () => ranked.find((r) => r.requestId === selectedId) ?? ranked[0] ?? null,
    [ranked, selectedId]
  );

  const supplierMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of suppliers) m.set(s.id, s.name);
    return m;
  }, [suppliers]);

  const maxPositiveVoI = useMemo(() => {
    let max = 0;
    for (const r of ranked) {
      const v = Number(r.netVoI);
      if (Number.isFinite(v) && v > max) max = v;
    }
    return max;
  }, [ranked]);

  const prepareDraft = async (targetLang: "EN" | "TA", openDrawer = false) => {
    setLang(targetLang);
    if (openDrawer) setDrawerOpen(true);
    setDraftState("DRAFTING");
    setToast(null);
    try {
      const res = await runOperation(
        "draft-evidence",
        "Preparing evidence request",
        () => api.draftEvidenceRequest(caseDoc.caseId, targetLang)
      );
      setDraft(res.draft);
      if (res.draft) {
        setDraftBody(
          targetLang === "TA" && res.draft.tamilQuestion
            ? `${res.draft.tamilQuestion}\n\n---\n${res.draft.body}`
            : res.draft.body
        );
        setDraftState("READY");
      } else {
        setDraftState("MISSING");
      }
    } catch (err) {
      setDraftState("MISSING");
      setToast({
        tone: "error",
        text: err instanceof ApiClientError ? err.message : "Failed to prepare evidence request.",
      });
    }
  };

  const handleCopy = async () => {
    const textToCopy =
      draftBody ||
      (selectedReq
        ? `Requesting verified ${selectedReq.missingField} for ${caseDoc.inventory.componentId} from ${selectedReq.supplierId}. Draft only — no real email sent.`
        : "");
    if (!textToCopy) return;
    try {
      await navigator.clipboard.writeText(textToCopy);
    } catch {
      // ignore clipboard errors in restricted contexts
    }
    setDraftState("COPIED");
    setToast({
      tone: "success",
      text: "Draft copied to clipboard. Draft only — no external supplier email was sent.",
    });
  };

  const topReq = ranked[0] ?? null;

  return (
    <div className="space-y-6">
      <ToastBanner message={toast} onDismiss={() => { setToast(null); }} />

      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-outline pb-4">
        <div>
          <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-primary">
            01 EVIDENCE INTELLIGENCE • VALUE-OF-INFORMATION (VoI)
          </p>
          <h1 className="mt-1 text-[26px] font-semibold leading-[32px] text-on-surface">
            Which question is worth asking first?
          </h1>
          <p className="mt-1 text-[13px] text-on-surface/80">
            Ask the supplier question that saves the most money first — before the decision cutoff closes.
          </p>
          <p className="mt-1 text-[13px] text-surface-secondary">
            Baseline fallback: {analysis.voi.baselineSupplierId ?? "None"} (
            <span className="font-mono tabular-nums">
              {analysis.voi.baselineLoss ? formatInr(analysis.voi.baselineLoss) : "Escalate"}
            </span>
            ) • Recommended action:{" "}
            <span className="font-mono font-medium text-on-surface">{analysis.voi.recommendedAction}</span>
          </p>
        </div>

        {permissions.canRunAnalysis && ranked.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={draftState === "DRAFTING"}
              onClick={() => void prepareDraft("EN", true)}
              className="inline-flex items-center gap-2 rounded-[6px] bg-primary px-3.5 py-2 text-[13px] font-medium text-on-primary hover:bg-primary-hover disabled:opacity-50"
            >
              <FileText className="h-4 w-4" aria-hidden="true" />
              <span>Request Evidence (EN)</span>
            </button>
            <button
              type="button"
              disabled={draftState === "DRAFTING"}
              onClick={() => void prepareDraft("TA", true)}
              className="inline-flex items-center gap-2 rounded-[6px] border border-outline-strong bg-surface px-3.5 py-2 text-[13px] font-medium text-on-surface hover:bg-surface-raised disabled:opacity-50"
            >
              <span>தமிழில் (TA)</span>
            </button>
          </div>
        )}
      </header>

      {ranked.length === 0 ? (
        <section className="rounded-[10px] border border-outline bg-surface p-6 text-[14px] text-surface-secondary">
          No missing evidence requests remain, or no feasible fallback exists within the decision cutoff.
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:items-start">
          {/* Left Panel: 01 Value-of-Information (VoI) Priority Matrix */}
          <section
            aria-label="Value-of-Information Priority Matrix"
            className="rounded-[10px] border border-outline bg-surface p-5 shadow-[0_1px_3px_rgba(24,45,48,0.04)]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline pb-3">
              <div className="flex items-center gap-2">
                <span className="font-mono text-[11px] font-semibold text-primary">01</span>
                <h2 className="text-[16px] font-semibold text-on-surface">
                  Value-of-Information (VoI) Priority Matrix
                </h2>
              </div>
              <div className="flex items-center gap-2">
                <span className="hidden rounded border border-outline bg-canvas px-2 py-0.5 font-mono text-[10px] font-medium text-surface-muted sm:inline">
                  [ENGINE: VOI_DETERMINISTIC]
                </span>
                <div
                  role="group"
                  aria-label="Draft language"
                  className="inline-flex rounded-[6px] border border-outline bg-canvas p-0.5"
                >
                  <button
                    type="button"
                    onClick={() => { setLang("EN"); }}
                    aria-pressed={lang === "EN"}
                    className={`rounded-[4px] px-2 py-0.5 font-mono text-[11px] font-semibold ${
                      lang === "EN" ? "bg-primary text-on-primary" : "text-surface-secondary hover:text-on-surface"
                    }`}
                  >
                    EN
                  </button>
                  <button
                    type="button"
                    onClick={() => { setLang("TA"); }}
                    aria-pressed={lang === "TA"}
                    className={`rounded-[4px] px-2 py-0.5 font-mono text-[11px] font-semibold ${
                      lang === "TA" ? "bg-primary text-on-primary" : "text-surface-secondary hover:text-on-surface"
                    }`}
                  >
                    தமிழ் (TA)
                  </button>
                </div>
              </div>
            </div>

            <p className="mt-3 text-[12px] text-surface-secondary">
              Ranked missing supplier proofs by net expected decision value (normalized to top feasible proof).
            </p>

            {topReq && (
              <div className="mt-3 rounded-[8px] border border-outline bg-surface-raised p-3">
                <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-primary">
                  HIGHEST-VALUE MISSING EVIDENCE
                </p>
                <p className="mt-0.5 text-[14px] font-semibold text-on-surface">
                  Verify {topReq.supplierId} ({supplierMap.get(topReq.supplierId) ?? topReq.supplierId}) — {topReq.missingField}
                </p>
              </div>
            )}

            <div className="mt-4 space-y-2.5" role="listbox" aria-label="Ranked missing evidence requests">
              {ranked.map((req) => {
                const isSelected = selectedReq?.requestId === req.requestId;
                const netVal = Number(req.netVoI);
                const pct =
                  maxPositiveVoI > 0 && Number.isFinite(netVal) && netVal > 0
                    ? Math.min(100, Math.round((netVal / maxPositiveVoI) * 100))
                    : 0;
                const barColor =
                  req.rank === 1 && req.feasibleInWindow && netVal > 0
                    ? "bg-[#15803D]"
                    : req.feasibleInWindow && netVal > 0
                      ? "bg-[#D95D39]"
                      : "bg-[#64748B]";

                return (
                  <button
                    key={req.requestId}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => { setSelectedId(req.requestId); }}
                    className={`w-full rounded-[8px] border p-3.5 text-left transition-colors duration-150 ${
                      isSelected
                        ? "border-primary bg-primary-container/25 ring-1 ring-primary/30"
                        : "border-outline bg-surface hover:border-outline-strong hover:bg-surface-raised/60"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-[13px] font-semibold text-primary">
                            0{req.rank}
                          </span>
                          <span className="text-[14px] font-semibold text-on-surface">
                            {req.supplierId} ({supplierMap.get(req.supplierId) ?? req.supplierId}) — {req.missingField}
                          </span>
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-[12px] font-semibold text-on-surface tabular-nums">
                        {pct}%
                      </span>
                    </div>

                    {/* True normalized bar */}
                    <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                      <div
                        className={`h-full rounded-full transition-all duration-200 ${barColor}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="grid grid-cols-3 gap-4 text-[11px]">
                        <div>
                          <span className="block text-surface-muted">Net VoI</span>
                          <span className="font-mono font-semibold text-on-surface tabular-nums">
                            {formatInr(req.netVoI)}
                          </span>
                        </div>
                        <div>
                          <span className="block text-surface-muted">Acquire</span>
                          <span className="font-mono font-medium text-on-surface tabular-nums">
                            {formatInr(req.acquisitionCost)}
                          </span>
                        </div>
                        <div>
                          <span className="block text-surface-muted">Response ETA</span>
                          <span className="font-mono font-medium text-on-surface tabular-nums">
                            {req.responseHours}h
                          </span>
                        </div>
                      </div>

                      {!req.feasibleInWindow ? (
                        <StatusBadge label="OUTSIDE CUTOFF" tone="critical" />
                      ) : req.rank === 1 && netVal > 0 ? (
                        <StatusBadge label="RECOMMENDED • HIGH RETURN" tone="verified" />
                      ) : (
                        <StatusBadge label="SECONDARY • VERIFY NEXT" tone="deadline" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Right Panel: 02 Evidence Request & Expected Payoff */}
          <section
            aria-label="Evidence Request and Expected Payoff"
            className="rounded-[10px] border border-outline bg-surface p-5 shadow-[0_1px_3px_rgba(24,45,48,0.04)]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline pb-3">
              <div className="flex items-center gap-2">
                <span className="font-mono text-[11px] font-semibold text-primary">02</span>
                <h2 className="text-[16px] font-semibold text-on-surface">
                  Evidence Request &amp; Expected Payoff
                </h2>
              </div>
              {draftState === "DRAFTING" && (
                <span className="rounded border border-[#D95D39]/40 bg-[#FFF1E6] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#C14D17]">
                  Preparing draft...
                </span>
              )}
            </div>

            {selectedReq ? (
              <div className="mt-4 space-y-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-[16px] font-semibold text-on-surface">
                    Verify {selectedReq.supplierId} ({selectedReq.missingField})
                  </h3>
                  <span className="font-mono text-[16px] font-semibold text-primary tabular-nums">
                    Expected Net VoI {formatInr(selectedReq.netVoI)}
                  </span>
                </div>

                {/* Payoff Matrix Table */}
                <div className="rounded-[8px] border border-outline bg-canvas p-3.5">
                  <p className="text-[12px] font-semibold text-on-surface">
                    {selectedReq.explanation}
                  </p>
                  <dl className="mt-3 space-y-1.5 border-t border-outline pt-2.5 text-[12px]">
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-surface-secondary">Baseline Loss (Fallback):</dt>
                      <dd className="font-mono font-medium text-on-surface tabular-nums">
                        {formatInr(analysis.voi.baselineLoss)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-surface-secondary">→ Post-Evidence Expected Loss:</dt>
                      <dd className="font-mono font-medium text-on-surface tabular-nums">
                        {formatInr(selectedReq.postEvidenceExpectedLoss)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-surface-secondary">→ Acquisition Cost:</dt>
                      <dd className="font-mono font-medium text-on-surface tabular-nums">
                        {formatInr(selectedReq.acquisitionCost)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2 border-t border-outline pt-1.5 font-semibold">
                      <dt className="text-on-surface">→ Net Value of Information (VoI):</dt>
                      <dd className="font-mono text-primary tabular-nums">
                        {formatInr(selectedReq.netVoI)}
                      </dd>
                    </div>
                  </dl>
                </div>

                {/* Feasibility & Provenance */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-outline bg-surface-raised px-3.5 py-2.5 text-[12px]">
                  <div>
                    <span className="font-medium text-on-surface">
                      ETA Feasibility: {selectedReq.responseHours}h response
                    </span>
                    <span className="block text-[11px] text-surface-secondary">
                      {selectedReq.isSyntheticAssumption
                        ? "Configured / modeled case assumption • Human verification required"
                        : "Authoritative supplier profile assumption"}
                    </span>
                  </div>
                  <StatusBadge
                    label={selectedReq.feasibleInWindow ? "FEASIBLE" : "INFEASIBLE IN WINDOW"}
                    tone={selectedReq.feasibleInWindow ? "verified" : "critical"}
                  />
                </div>

                {inspectPayoff && (
                  <div className="rounded-[8px] border border-info/30 bg-[#F0F7FF] p-3 text-[12px] text-on-surface">
                    <div className="flex items-center gap-1.5 font-semibold text-info">
                      <Info className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Counterfactual Payoff Formula</span>
                    </div>
                    <p className="mt-1 font-mono text-[11px] text-surface-secondary tabular-nums">
                      Net VoI = {formatInr(analysis.voi.baselineLoss)} − {formatInr(selectedReq.postEvidenceExpectedLoss)} −{" "}
                      {formatInr(selectedReq.acquisitionCost)} = {formatInr(selectedReq.netVoI)}
                    </p>
                  </div>
                )}

                {/* Draft Preview */}
                <div className="rounded-[8px] border border-outline bg-canvas p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-surface-muted">
                      DRAFT PREVIEW ({lang}) • DRAFT ONLY (NO REAL DISPATCH)
                    </span>
                    {draft && (
                      <span className="font-mono text-[10px] text-surface-muted">
                        Cutoff: {formatTimestampShort(draft.responseDeadlineIso)}
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 line-clamp-3 whitespace-pre-wrap font-mono text-[11px] text-surface-secondary">
                    {draftBody ||
                      `Subject: Urgent verification (${selectedReq.missingField}) — ${caseDoc.inventory.componentId}\nConfirm verified ${selectedReq.missingField} for ${selectedReq.supplierId} within ${selectedReq.responseHours}h.`}
                  </p>
                </div>

                {/* Action Strip */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {permissions.canRunAnalysis && (
                    <button
                      type="button"
                      disabled={draftState === "DRAFTING"}
                      onClick={() => void prepareDraft(lang, true)}
                      className="inline-flex items-center gap-1.5 rounded-[6px] bg-[#0F4C5C] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#0B3A47] disabled:opacity-50"
                    >
                      <span>Prepare Evidence Request</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleCopy()}
                    className="inline-flex items-center gap-1.5 rounded-[6px] border border-outline-strong bg-surface px-3 py-2 text-[13px] font-medium text-on-surface hover:bg-surface-raised"
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{draftState === "COPIED" ? "Copied" : "Copy Draft"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { setInspectPayoff((v) => !v); }}
                    aria-expanded={inspectPayoff}
                    className="inline-flex items-center gap-1.5 rounded-[6px] border border-outline bg-canvas px-3 py-2 text-[13px] font-medium text-surface-secondary hover:bg-surface-raised hover:text-on-surface"
                  >
                    <span>{inspectPayoff ? "Hide Expected Payoff" : "Inspect Expected Payoff"}</span>
                  </button>
                </div>
              </div>
            ) : null}
          </section>
        </div>
      )}

      {/* Live Shareable Supplier Counter-Quote Portal & Walk-Away Guardrails */}
      <SupplierQuotePortalSection
        caseId={caseDoc.caseId}
        suppliers={suppliers}
        permissions={permissions}
      />

      {/* Footer Navigation to Pillar 03 */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-outline bg-surface px-5 py-3">
        <span className="text-[13px] text-surface-secondary">
          Only human-verified supplier evidence updates eligibility and approval gates.
        </span>
        <Link
          href={`/cases/${caseDoc.caseId}/approval`}
          className="inline-flex items-center gap-2 rounded-[6px] border border-outline-strong bg-surface px-3.5 py-2 text-[13px] font-medium text-on-surface hover:bg-surface-raised"
        >
          <span>Continue to Approval</span>
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>

      {/* Draft Evidence Request Drawer */}
      <Drawer
        open={drawerOpen}
        onClose={() => { setDrawerOpen(false); }}
        title="Targeted Clarification Draft"
        subtitle={
          draft
            ? `${draft.supplierName} (${draft.supplierId}) • Status: DRAFT_ONLY`
            : "Generating backend draft..."
        }
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <StatusBadge
              label={
                draftState === "DRAFTING"
                  ? "Drafting..."
                  : draftState === "COPIED"
                    ? "Copied to clipboard"
                    : draftState === "READY"
                      ? "Draft prepared just now"
                      : "No draft"
              }
              tone={draftState === "COPIED" ? "verified" : draftState === "READY" ? "info" : "neutral"}
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void prepareDraft("EN", false)}
                className="rounded border border-outline px-2.5 py-1 text-[12px] font-medium hover:bg-surface-raised"
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => void prepareDraft("TA", false)}
                className="rounded border border-outline px-2.5 py-1 text-[12px] font-medium hover:bg-surface-raised"
              >
                தமிழ் (TA)
              </button>
            </div>
          </div>

          {draft && (
            <>
              <div className="rounded-[6px] border border-deadline/30 bg-warning-container p-3 text-[12px] text-on-surface">
                Draft only. A team member controls external communication. Response cutoff:{" "}
                <span className="font-mono">{formatTimestampShort(draft.responseDeadlineIso)}</span>
              </div>

              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-surface-muted">Subject</p>
                <p className="mt-1 rounded border border-outline bg-surface-raised px-3 py-2 text-[13px] font-medium">
                  {draft.subject}
                </p>
              </div>
              <div>
                <label htmlFor="draft-body" className="block text-[12px] font-medium text-surface-secondary">
                  Editable Draft Message
                </label>
                <textarea
                  id="draft-body"
                  rows={10}
                  value={draftBody}
                  onChange={(e) => { setDraftBody(e.target.value); }}
                  className="mt-1 w-full rounded-[6px] border border-outline px-3 py-2 font-mono text-[12px] focus:border-primary focus:outline-none"
                />
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="inline-flex items-center gap-2 rounded-[6px] bg-primary px-4 py-2 text-[13px] font-medium text-on-primary hover:bg-primary-hover"
                >
                  {draftState === "COPIED" ? <CheckCircle2 className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  <span>{draftState === "COPIED" ? "Copied to clipboard" : "Copy draft"}</span>
                </button>
              </div>
            </>
          )}
        </div>
      </Drawer>
    </div>
  );
}
