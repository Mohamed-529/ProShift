"use client";

import { CheckCircle2, Clock, FileCheck2, GitCompareArrows, Radar, ShieldCheck } from "lucide-react";
import type { CaseDocument, StoredEvidence } from "@/lib/api/types";

export type ScreenKey =
  | "desk"
  | "evidence-priority"
  | "approval"
  | "review-hold"
  | "reopening"
  | "impact-audit"
  | "recovery-pack";

type PillarStatus = "completed" | "current" | "critical" | "future";

export function FivePillarRail({
  screen,
  caseDoc,
  evidence,
}: {
  caseId: string;
  screen: ScreenKey;
  caseDoc: CaseDocument | null;
  evidence: StoredEvidence[];
}) {
  const hasConflict = evidence.some((e) => e.status === "CONFLICT" && !e.rejectedReason);
  const state = caseDoc?.state ?? "DRAFT";

  // Derive highest completed lifecycle stage (1..5) strictly from authoritative case state
  const lifecycleStage = (() => {
    if (state === "EXECUTED") return 5;
    if (state === "APPROVED") return 4;
    if (state === "INVALIDATED_REOPENED" || state === "REVIEW_HOLD" || hasConflict) return 3;
    if (state === "AWAITING_APPROVAL") return 3;
    return 1;
  })();

  const screenStage = (() => {
    if (screen === "recovery-pack") return 5;
    if (screen === "impact-audit") return 4;
    if (screen === "approval" || screen === "review-hold" || screen === "reopening") return 3;
    if (screen === "desk") return 2;
    return 1;
  })();

  const currentStage = Math.max(lifecycleStage, Math.min(screenStage, lifecycleStage + 1));

  const statusFor = (num: number, isCriticalStage = false): PillarStatus => {
    if (isCriticalStage) return "critical";
    if (num < lifecycleStage) return "completed";
    if (num === currentStage || num === lifecycleStage) return "current";
    return "future";
  };

  const pillars = [
    {
      num: 1,
      code: "01",
      title: "Evidence Intelligence",
      desc: "Rank missing facts by ₹ decision value",
      icon: Radar,
      status: statusFor(1, hasConflict && lifecycleStage <= 1),
      badge: hasConflict && lifecycleStage <= 1 ? "HOLD" : null,
    },
    {
      num: 2,
      code: "02",
      title: "Decision Deadline",
      desc: "Track runway before fallback expires",
      icon: Clock,
      status: statusFor(2),
      badge: null,
    },
    {
      num: 3,
      code: "03",
      title: "Self-Invalidating Approval",
      desc: "Reopen automatically when facts change",
      icon: GitCompareArrows,
      status: statusFor(
        3,
        state === "INVALIDATED_REOPENED" || state === "REVIEW_HOLD" || hasConflict
      ),
      badge:
        state === "INVALIDATED_REOPENED"
          ? "REOPENED"
          : state === "REVIEW_HOLD" || hasConflict
            ? "HOLD"
            : state === "APPROVED" || state === "EXECUTED"
              ? "APPROVED"
              : null,
    },
    {
      num: 4,
      code: "04",
      title: "Rescue Planner",
      desc: "Size split-delivery bridge quantities",
      icon: ShieldCheck,
      status: statusFor(4),
      badge: null,
    },
    {
      num: 5,
      code: "05",
      title: "Verified Recovery Pack",
      desc: "Export PO draft, PDF & SHA-256 receipt",
      icon: FileCheck2,
      status: state === "EXECUTED" ? "completed" : statusFor(5),
      badge: state === "EXECUTED" ? "EXECUTED" : null,
    },
  ] as const;

  return (
    <div
      role="region"
      aria-label="Five-pillar workflow progress"
      className="border-b border-outline bg-surface px-4 py-2 sm:px-6"
    >
      <div className="mx-auto grid max-w-[1360px] grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-5">
        {pillars.map((p) => {
          const Icon = p.status === "completed" ? CheckCircle2 : p.icon;
          const cardStyle =
            p.status === "completed"
              ? "border-[#15803D]/30 bg-[#15803D]/5 text-[#15803D]"
              : p.status === "critical"
                ? "border-[#B91C1C]/40 bg-critical-container/50 text-[#B91C1C]"
                : p.status === "current"
                  ? "border-[#0F4C5C] ring-1 ring-[#0F4C5C]/25 bg-primary-container/70 text-[#0F4C5C]"
                  : "border-[#E2E8F0] bg-canvas/50 text-[#64748B]";

          const iconStyle =
            p.status === "completed"
              ? "text-[#15803D]"
              : p.status === "critical"
                ? "text-[#B91C1C]"
                : p.status === "current"
                  ? "text-[#0F4C5C]"
                  : "text-[#64748B]";

          const badgeStyle =
            p.status === "critical"
              ? "bg-critical-container text-[#B91C1C]"
              : p.status === "completed"
                ? "bg-[#15803D]/15 text-[#15803D]"
                : "bg-surface-raised text-surface-secondary";

          return (
            <div
              key={p.code}
              title={p.desc}
              aria-current={p.status === "current" ? "step" : undefined}
              className={`flex items-center justify-between gap-2 rounded-[6px] border px-2.5 py-1.5 text-left select-none ${cardStyle}`}
            >
              <span className="flex min-w-0 items-center gap-2">
                <Icon
                  className={`h-3.5 w-3.5 shrink-0 ${iconStyle}`}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span className="min-w-0">
                  <span className="block truncate text-[11px] font-semibold leading-tight">
                    <span className="mr-1 font-mono text-[10px] opacity-75">{p.code}</span>
                    {p.title}
                  </span>
                </span>
              </span>
              {p.badge && (
                <span className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold ${badgeStyle}`}>
                  {p.badge}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
