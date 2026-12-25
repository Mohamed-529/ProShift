"use client";

import { use, useEffect, useState, type SyntheticEvent } from "react";
import { AlertTriangle, CheckCircle2, ShieldCheck } from "lucide-react";
import { api, ApiClientError } from "@/lib/api/client";
import type { PublicSupplierQuoteContext } from "@/lib/api/types";
import { formatNumberIn, formatTimestampShort } from "@/lib/format";
import { ProofShiftLogo } from "@/components/ui/ProofShiftLogo";

export default function SupplierCounterQuotePortalPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = use(params);
  const [ctx, setCtx] = useState<PublicSupplierQuoteContext | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [unitPrice, setUnitPrice] = useState(480);
  const [confirmedCapacityUnits, setConfirmedCapacityUnits] = useState(5000);
  const [deliveryHours, setDeliveryHours] = useState(48);
  const [qualityCertConfirmed, setQualityCertConfirmed] = useState(true);
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<{
    submittedAtIso: string;
    createdEvidenceCount: number;
    contradictionsDetected: number;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .getPublicQuoteContext(token)
      .then((res) => {
        if (cancelled) return;
        setCtx(res);
        setConfirmedCapacityUnits(res.requiredQuantityUnits);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof ApiClientError ? err.message : "Quote link is invalid or expired.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const handleSubmit = async (e: SyntheticEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.submitPublicQuote(token, {
        unitPrice,
        confirmedCapacityUnits,
        deliveryHours,
        qualityCertConfirmed,
        notes,
      });
      setReceipt({
        submittedAtIso: res.submittedAtIso,
        createdEvidenceCount: res.createdEvidenceCount,
        contradictionsDetected: res.contradictionsDetected,
      });
      if (ctx) {
        setCtx({ ...ctx, status: "SUBMITTED", submittedAtIso: res.submittedAtIso });
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to submit quotation.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="min-h-screen bg-canvas px-4 py-8 text-on-surface sm:px-6">
      <div className="mx-auto max-w-xl space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-outline pb-4">
          <div className="flex items-center gap-2.5">
            <ProofShiftLogo size={28} showWordmark={false} />
            <div>
              <span className="block text-[15px] font-semibold tracking-tight text-on-surface">
                ProofShift Vendor Response Desk
              </span>
              <span className="block font-mono text-[11px] text-surface-secondary">
                VERIFIED SUPPLIER COUNTER-QUOTE PORTAL
              </span>
            </div>
          </div>
        </header>

        {loading ? (
          <div className="rounded-[10px] border border-outline bg-surface p-6 text-[14px] text-surface-secondary">
            Loading supplier RFQ context...
          </div>
        ) : error && !ctx ? (
          <div className="rounded-[10px] border border-critical/40 bg-critical-container p-6">
            <div className="flex items-center gap-2 text-critical">
              <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden="true" />
              <h1 className="text-[17px] font-semibold">Supplier Quote Link Unavailable</h1>
            </div>
            <p className="mt-2 text-[13px] text-on-surface">{error}</p>
          </div>
        ) : ctx ? (
          <section className="rounded-[10px] border border-outline bg-surface p-5 shadow-sm sm:p-6">
            <div className="border-b border-outline pb-4">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-primary">
                URGENT SHORTAGE RFQ • {ctx.caseId}
              </p>
              <h1 className="mt-1 text-[22px] font-semibold text-on-surface">
                {ctx.supplierName} ({ctx.supplierId})
              </h1>
              <p className="mt-1 text-[13px] text-surface-secondary">
                Component <span className="font-mono font-semibold text-on-surface">{ctx.componentId}</span> • Target Demand{" "}
                <span className="font-mono font-semibold text-on-surface">
                  {formatNumberIn(ctx.requiredQuantityUnits)} units
                </span>{" "}
                • Link valid until {formatTimestampShort(ctx.expiresAtIso)}
              </p>
            </div>

            {ctx.status === "SUBMITTED" || receipt ? (
              <div className="mt-5 space-y-3 rounded-[8px] border border-[#15803D]/35 bg-[#ECFDF5] p-4 text-[#15803D]">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
                  <h2 className="text-[16px] font-semibold">Counter-Quote Recorded for Buyer Verification</h2>
                </div>
                <p className="text-[13px] text-on-surface">
                  Your structured quotation has been cryptographically logged into case{" "}
                  <span className="font-mono font-semibold">{ctx.caseId}</span> and routed to the procurement &amp; quality verification queue.
                </p>
                {receipt && (
                  <p className="font-mono text-[11px] text-surface-secondary">
                    Evidence claims logged: {receipt.createdEvidenceCount} • Submitted:{" "}
                    {formatTimestampShort(receipt.submittedAtIso)}
                  </p>
                )}
              </div>
            ) : (
              <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
                {error && (
                  <p className="rounded-[6px] border border-critical/35 bg-critical-container px-3 py-2 text-[13px] text-critical">
                    {error}
                  </p>
                )}

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <label htmlFor="sq-price" className="block text-[12px] font-medium text-on-surface">
                      Unit Price ({ctx.currency})
                    </label>
                    <input
                      id="sq-price"
                      type="number"
                      min={1}
                      step="0.01"
                      required
                      value={unitPrice}
                      onChange={(e) => { setUnitPrice(Number(e.target.value)); }}
                      className="mt-1 w-full rounded-[6px] border border-outline-strong px-3 py-2 font-mono text-[16px] sm:text-[14px]"
                    />
                  </div>

                  <div>
                    <label htmlFor="sq-cap" className="block text-[12px] font-medium text-on-surface">
                      Confirmed Allocation (Units)
                    </label>
                    <input
                      id="sq-cap"
                      type="number"
                      min={1}
                      required
                      value={confirmedCapacityUnits}
                      onChange={(e) => { setConfirmedCapacityUnits(Number(e.target.value)); }}
                      className="mt-1 w-full rounded-[6px] border border-outline-strong px-3 py-2 font-mono text-[16px] sm:text-[14px]"
                    />
                  </div>

                  <div>
                    <label htmlFor="sq-hrs" className="block text-[12px] font-medium text-on-surface">
                      Delivery Lead Time (Hours)
                    </label>
                    <input
                      id="sq-hrs"
                      type="number"
                      min={1}
                      required
                      value={deliveryHours}
                      onChange={(e) => { setDeliveryHours(Number(e.target.value)); }}
                      className="mt-1 w-full rounded-[6px] border border-outline-strong px-3 py-2 font-mono text-[16px] sm:text-[14px]"
                    />
                  </div>
                </div>

                <label className="flex items-start gap-2.5 rounded-[8px] border border-outline bg-canvas p-3 text-[13px]">
                  <input
                    type="checkbox"
                    checked={qualityCertConfirmed}
                    onChange={(e) => { setQualityCertConfirmed(e.target.checked); }}
                    className="mt-0.5 h-4 w-4 accent-[#0F4C5C]"
                  />
                  <span>
                    Confirm active IATF 16949 / ISO 9001 quality certification covers component{" "}
                    <strong className="font-mono">{ctx.componentId}</strong>.
                  </span>
                </label>

                <div>
                  <label htmlFor="sq-notes" className="block text-[12px] font-medium text-on-surface">
                    Dispatch Terms &amp; Notes (English / தமிழ் / Tanglish supported)
                  </label>
                  <textarea
                    id="sq-notes"
                    rows={4}
                    value={notes}
                    onChange={(e) => { setNotes(e.target.value); }}
                    placeholder="e.g., Confirmed firm price ex-works Coimbatore; dispatch truck ready in 48 hours / 48 மணி நேரத்தில் உறுதி செய்யப்பட்ட டெலிவரி."
                    className="mt-1 w-full resize-y rounded-[6px] border border-outline-strong px-3 py-2 text-[16px] sm:text-[13px]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[44px] w-full rounded-[6px] bg-[#0F4C5C] px-4 py-2.5 text-[14px] font-semibold text-white hover:bg-[#0B3A47] disabled:opacity-50"
                >
                  {submitting ? "Submitting Verified Quote..." : "Submit Binding Counter-Quote"}
                </button>
              </form>
            )}

            <div className="mt-5 flex items-center gap-2 border-t border-outline pt-3 text-[11px] text-surface-muted">
              <ShieldCheck className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              <span>
                All submitted supplier claims enter UNVERIFIED / REVIEW HOLD state until verified by an authorized buyer role.
              </span>
            </div>
          </section>
        ) : null}
      </div>
    </main>
  );
}
