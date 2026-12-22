"use client";

import { AlertCircle, CheckCircle2, X } from "lucide-react";

export interface ToastMessage {
  tone: "success" | "error" | "info";
  text: string;
}

export function ToastBanner({
  message,
  onDismiss,
}: {
  message: ToastMessage | null;
  onDismiss: () => void;
}) {
  if (!message) return null;

  const cls =
    message.tone === "success"
      ? "border-success/30 bg-success-container text-on-success-container"
      : message.tone === "error"
        ? "border-critical/30 bg-critical-container text-on-critical-container"
        : "border-info/30 bg-info-container text-on-info-container";

  const Icon = message.tone === "success" ? CheckCircle2 : AlertCircle;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`mb-4 flex items-center justify-between gap-3 rounded-[8px] border px-4 py-3 text-[13px] font-medium ${cls}`}
    >
      <div className="flex items-center gap-2">
        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{message.text}</span>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notification"
        className="rounded p-0.5 hover:bg-black/5"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
