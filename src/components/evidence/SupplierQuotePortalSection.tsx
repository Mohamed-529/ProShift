"use client";

import { useCallback, useEffect, useState } from "react";
import { Copy, ExternalLink, Link2, Lock, RefreshCw } from "lucide-react";
import { api, ApiClientError } from "@/lib/api/client";
import type {
  CreatedSupplierQuoteLink,
  StoredSupplier,
  SupplierQuoteLinkItem,
} from "@/lib/api/types";
import type { RolePermissions } from "@/hooks/useAuthSession";
import { formatInr, formatNumberIn, formatTimestampShort } from "@/lib/format";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ToastBanner, type ToastMessage } from "@/components/ui/ToastBanner";

export function SupplierQuotePortalSection({
  caseId,
  suppliers,
  permissions,
  onReloadWorkspace,
}: {
  caseId: string;
  suppliers: StoredSupplier[];
  permissions: RolePermissions;
  onReloadWorkspace?: () => Promise<void>;
}) {
  const [selectedSupId, setSelectedSupId] = useState<string>(suppliers[0]?.id ?? "");
  const [links, setLinks] = useState<SupplierQuoteLinkItem[]>([]);
  const [latestIssued, setLatestIssued] = useState<CreatedSupplierQuoteLink | null>(null);
  const [issuing, setIssuing] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  useEffect(() => {
    if (!suppliers.some((s) => s.id === selectedSupId) && suppliers[0]) {
      setSelectedSupId(suppliers[0].id);
    }
  }, [suppliers, selectedSupId]);

  const loadLinks = useCallback(async () => {
    try {
      const res = await api.listQuoteLinks(caseId);
      setLinks(res.items);
    } catch {
      // non-blocking
    }
  }, [caseId]);

  useEffect(() => {
    void loadLinks();
  }, [loadLinks]);

  const handleIssueLink = async () => {
    if (!selectedSupId) return;
    setIssuing(true);
    setToast(null);
    try {
      const created = await api.createQuoteLink(caseId, {
        supplierId: selectedSupId,
        expiresInHours: 24,
      });
      setLatestIssued(created);
      await loadLinks();
      setToast({
        tone: "success",
        text: `Generated live counter-quote portal link for ${created.supplierName}.`,
      });
    } catch (err) {
      setToast({
        tone: "error",
        text: err instanceof ApiClientError ? err.message : "Failed to generate quote portal link.",
      });
    } finally {
      setIssuing(false);
    }
  };

  const copyPortalUrl = async (portalPath: string) => {
    const fullUrl =
      typeof window !== "undefined" ? `${window.location.origin}${portalPath}` : portalPath;
    try {
      await navigator.clipboard.writeText(fullUrl);
    } catch {
      // ignore clipboard errors
    }
    setToast({ tone: "success", text: "Shareable supplier portal link copied to clipboard." });
  };

  if (suppliers.length === 0) return null;

  return (
    <section
      aria-label="Live Shareable Supplier Counter-Quote Portal"
      className="rounded-[10px] border border-outline bg-surface p-5"
    >
      <ToastBanner message={toast} onDismiss={() => { setToast(null); }} />

      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-outline pb-3.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Link2 className="h-4 w-4 text-primary" aria-hidden="true" />
            <h2 className="text-[16px] font-semibold text-on-surface">
              1-Click Live Supplier Counter-Quote Portal &amp; Walk-Away Guardrails
            </h2>
            <span className="rounded border border-outline bg-canvas px-2 py-0.5 font-mono text-[10px] font-semibold text-surface-secondary">
              TOKEN-SCOPED PORTAL
            </span>
          </div>
          <p className="mt-0.5 text-[12px] text-surface-secondary">
            Issue a single-use external RFQ portal link for any supplier. Walk-away price ceilings stay strictly buyer-private while submitted quotes auto-route through contradiction checks into Review Hold.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            void loadLinks();
            if (onReloadWorkspace) void onReloadWorkspace();
          }}
          className="inline-flex items-center gap-1.5 rounded-[6px] border border-outline bg-canvas px-2.5 py-1.5 text-[12px] font-medium text-on-surface hover:bg-surface-raised"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Refresh Quotes</span>
        </button>
      </div>

      {permissions.canIngestEvidence && (
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1">
            <label htmlFor="quote-portal-sup" className="block text-[11px] font-medium text-surface-muted">
              Select Supplier for Counter-Quote Portal Link
            </label>
            <select
              id="quote-portal-sup"
              value={selectedSupId}
              onChange={(e) => { setSelectedSupId(e.target.value); }}
              className="mt-1 w-full rounded-[6px] border border-outline-strong bg-surface px-3 py-2 text-[13px]"
            >
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.id}) — Current {formatInr(s.unitPrice)}/u • {s.deliveryHours}h
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            disabled={issuing || !selectedSupId}
            onClick={() => void handleIssueLink()}
            className="inline-flex w-full items-center justify-center gap-2 rounded-[6px] bg-primary px-4 py-2 text-[13px] font-medium text-on-primary hover:bg-primary-hover disabled:opacity-50 sm:w-auto"
          >
            <Link2 className="h-4 w-4" aria-hidden="true" />
            <span>{issuing ? "Generating Link..." : "Generate Supplier Portal Link"}</span>
          </button>
        </div>
      )}

      {latestIssued && (
        <div className="mt-4 rounded-[8px] border border-primary/35 bg-primary-container/25 p-4 text-[12px]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-on-surface">
              Active Portal Link for {latestIssued.supplierName} ({latestIssued.supplierId})
            </span>
            <span className="inline-flex items-center gap-1 rounded bg-surface px-2 py-0.5 font-mono text-[10px] font-semibold text-primary">
              <Lock className="h-3 w-3" aria-hidden="true" />
              <span>BUYER GUARDRAILS HIDDEN ON PORTAL</span>
            </span>
          </div>

          <p className="mt-2 break-all rounded border border-outline bg-surface px-3 py-2 font-mono text-[11px] text-on-surface">
            {typeof window !== "undefined"
              ? `${window.location.origin}${latestIssued.portalPath}`
              : latestIssued.portalPath}
          </p>

          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="font-mono text-[11px] text-surface-secondary tabular-nums">
              Internal Walk-Away Ceiling:{" "}
              <strong className="text-on-surface">{formatInr(latestIssued.buyerInternalGuardrails.maxWalkAwayUnitPrice)}/u</strong>{" "}
              • Max Safe Lead-Time:{" "}
              <strong className="text-on-surface">{latestIssued.buyerInternalGuardrails.maxSafeDeliveryHours}h</strong>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void copyPortalUrl(latestIssued.portalPath)}
                className="inline-flex items-center gap-1.5 rounded-[6px] border border-outline-strong bg-surface px-3 py-1.5 text-[12px] font-medium hover:bg-surface-raised"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Copy Link</span>
              </button>
              <a
                href={latestIssued.portalPath}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-[6px] bg-[#0F4C5C] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-[#0B3A47]"
              >
                <span>Open Supplier Portal</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </div>
          </div>
        </div>
      )}

      {links.length > 0 && (
        <div className="mt-4 space-y-2">
          <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-surface-muted">
            Issued Counter-Quote Tokens &amp; Guardrail Evaluation ({links.length})
          </p>
          <div className="divide-y divide-outline rounded-[8px] border border-outline bg-canvas">
            {links.map((item) => (
              <div key={item.tokenPreview} className="flex flex-col justify-between gap-2 p-3 text-[12px] sm:flex-row sm:items-center">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-on-surface">
                      {item.supplierName} ({item.supplierId})
                    </span>
                    <span className="font-mono text-[11px] text-surface-muted">{item.tokenPreview}</span>
                    <StatusBadge
                      label={item.status}
                      tone={item.status === "SUBMITTED" ? "verified" : "info"}
                    />
                  </div>
                  {item.submittedQuote ? (
                    <p className="mt-1 font-mono text-[11px] text-on-surface tabular-nums">
                      Quoted: {formatInr(item.submittedQuote.unitPrice)}/u •{" "}
                      {formatNumberIn(item.submittedQuote.confirmedCapacityUnits)} units •{" "}
                      {item.submittedQuote.deliveryHours}h lead-time
                      {item.submittedQuote.contradictionsDetected > 0
                        ? ` • ${item.submittedQuote.contradictionsDetected} contradiction(s) flagged`
                        : " • Queued for human verification"}
                    </p>
                  ) : (
                    <p className="mt-0.5 text-[11px] text-surface-secondary">
                      Awaiting supplier response • Expires {formatTimestampShort(item.expiresAtIso)} • Buyer ceiling{" "}
                      <span className="font-mono">{formatInr(item.buyerGuardrails.maxWalkAwayUnitPrice)}/u</span>
                    </p>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <StatusBadge
                    label={item.buyerGuardrails.evaluationStatus.replace(/_/g, " ")}
                    tone={
                      item.buyerGuardrails.evaluationStatus === "WITHIN_GUARDRAILS"
                        ? "verified"
                        : item.buyerGuardrails.evaluationStatus === "AWAITING_QUOTE"
                          ? "neutral"
                          : "critical"
                    }
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
