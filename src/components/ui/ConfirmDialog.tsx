"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  tone = "primary",
  requireReason = true,
  defaultReason = "",
  submitting = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  tone?: "primary" | "critical";
  requireReason?: boolean;
  defaultReason?: string;
  submitting?: boolean;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
}) {
  const [reason, setReason] = useState(defaultReason);

  useEffect(() => {
    if (open) setReason(defaultReason);
  }, [open, defaultReason]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); };
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-on-surface/25 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onCancel}
    >
      <div
        className="w-full max-w-md rounded-[10px] border border-outline bg-surface p-6 shadow-xl"
        onClick={(e) => { e.stopPropagation(); }}
      >
        <div className="flex items-start justify-between gap-4">
          <h3 className="text-[18px] font-semibold text-on-surface">{title}</h3>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close dialog"
            className="rounded-[6px] p-1 text-surface-secondary hover:bg-surface-raised"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <p className="mt-2 text-[14px] leading-5 text-surface-secondary">{description}</p>
        {requireReason && (
          <div className="mt-4">
            <label
              htmlFor="ps-confirm-reason"
              className="block text-[12px] font-medium text-on-surface"
            >
              Authorization reason (recorded in audit log)
            </label>
            <textarea
              id="ps-confirm-reason"
              rows={3}
              value={reason}
              onChange={(e) => { setReason(e.target.value); }}
              placeholder="Enter concise rationale (minimum 3 characters)"
              className="mt-1.5 w-full rounded-[6px] border border-outline-strong bg-surface px-3 py-2 text-[14px] text-on-surface focus:border-primary focus:outline-none"
            />
          </div>
        )}
        <div className="mt-6 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={submitting}
            className="rounded-[6px] border border-outline-strong bg-surface px-4 py-2 text-[14px] font-medium text-on-surface transition-colors duration-150 hover:bg-surface-raised disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={submitting || (requireReason && reason.trim().length < 3)}
            onClick={() => { onConfirm(reason.trim()); }}
            className={`rounded-[6px] px-4 py-2 text-[14px] font-medium text-on-primary transition-colors duration-150 disabled:opacity-50 ${
              tone === "critical"
                ? "bg-critical hover:bg-on-critical-container"
                : "bg-primary hover:bg-primary-hover"
            }`}
          >
            {submitting ? "Processing..." : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
