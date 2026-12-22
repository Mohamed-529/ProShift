"use client";

import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  PauseCircle,
  ShieldAlert,
  XCircle,
} from "lucide-react";

export type BadgeTone =
  | "primary"
  | "verified"
  | "deadline"
  | "critical"
  | "info"
  | "neutral";

const TONE_CLASSES: Record<BadgeTone, string> = {
  primary: "bg-primary-container text-on-primary-container border-outline-strong",
  verified: "bg-success-container text-on-success-container border-success/25",
  deadline: "bg-deadline-container text-on-deadline-container border-deadline/25",
  critical: "bg-critical-container text-on-critical-container border-critical/25",
  info: "bg-info-container text-on-info-container border-info/25",
  neutral: "bg-surface-raised text-on-surface border-outline",
};

export function inferToneForStatus(status: string): BadgeTone {
  switch (status) {
    case "VERIFIED":
    case "ELIGIBLE":
    case "APPROVED":
    case "EXECUTED":
    case "ACTIVE":
    case "LIVE_GEMINI":
      return "verified";
    case "CONFLICT":
    case "INVALIDATED_REOPENED":
    case "INVALIDATED":
    case "REJECTED":
    case "DEADLINE_EXPIRED":
    case "ESCALATED":
    case "BLOCKED":
      return "critical";
    case "UNVERIFIED":
    case "CONDITIONAL":
    case "AWAITING_APPROVAL":
    case "EVIDENCE_PENDING":
    case "HUMAN_REVIEW_REQUIRED":
    case "PROVIDER_UNAVAILABLE":
      return "deadline";
    case "INVESTIGATING":
    case "OFFLINE_DETERMINISTIC":
    case "RECOMMENDATION_READY":
      return "info";
    default:
      return "neutral";
  }
}

export function StatusBadge({
  label,
  tone,
  pulseDot = false,
}: {
  label: string;
  tone?: BadgeTone | undefined;
  pulseDot?: boolean;
}) {
  const resolved = tone ?? inferToneForStatus(label);
  const Icon =
    resolved === "verified"
      ? CheckCircle2
      : resolved === "critical"
        ? XCircle
        : resolved === "deadline"
          ? AlertTriangle
          : resolved === "info"
            ? Clock
            : resolved === "primary"
              ? ShieldAlert
              : PauseCircle;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-[4px] border px-2 py-0.5 text-[12px] font-medium leading-4 whitespace-nowrap ${TONE_CLASSES[resolved]}`}
    >
      {pulseDot ? (
        <span
          aria-hidden="true"
          className={`h-1.5 w-1.5 rounded-full ps-pulse-dot ${
            resolved === "critical"
              ? "bg-critical"
              : resolved === "deadline"
                ? "bg-deadline"
                : resolved === "verified"
                  ? "bg-success"
                  : "bg-primary"
          }`}
        />
      ) : (
        <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
      )}
      <span>{label}</span>
    </span>
  );
}
