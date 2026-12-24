"use client";

import { useState } from "react";
import { CheckCircle2, Clock, FileCheck2, GitCompareArrows, HelpCircle, Lock, Radar, ShieldCheck } from "lucide-react";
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
  const [openHelp, setOpenHelp] = useState<string | null>(null);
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
      desc: "Ranks missing supplier proofs by expected ₹/hr savings.",
      icon: Radar,
      status: statusFor(1, hasConflict && lifecycleStage <= 1),
      badge: hasConflict && lifecycleStage <= 1 ? "HOLD" : null,
    },
    {
      num: 2,
      code: "02",
      title: "Decision Deadline",
      desc: "Tracks 18h/14h safe decision cutoff before stockout.",
      icon: Clock,
      status: statusFor(2),
      badge: null,
    },
    {
      num: 3,
      code: "03",
      title: "Self-Invalidating Approval",
      desc: "Locked until evidence is verified; auto-reopens if supplier terms change.",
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
      desc: "Unlocks when an approval is invalidated or a shortage requires a split bridge.",
      icon: ShieldCheck,
      status: statusFor(4),
      badge: null,
    },
    {
      num: 5,
      code: "05",
      title: "Verified Recovery Pack",
      desc: "Locked until rescue allocation is approved and all required evidence is verified.",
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
      <div className="mx-auto flex max-w-[1360px] items-center gap-2">
        <div className="grid min-w-0 flex-1 grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-5">
          {pillars.map((p) => {
            const Icon =
              p.status === "completed"
                ? CheckCircle2
                : p.status === "future"
                  ? Lock
                  : p.icon;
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

            const statusNote =
              p.status === "completed"
                ? "Completed"
                : p.status === "critical"
                  ? "Action required"
                  : p.status === "current"
                    ? "Active stage"
                    : "Locked / pending";

            const isOpen = openHelp === p.code;

            return (
              <div
                key={p.code}
                title={p.desc}
                aria-current={p.status === "current" ? "step" : undefined}
                className={`group relative flex items-center justify-between gap-1.5 rounded-[6px] border px-2.5 py-1.5 text-left select-none ${cardStyle}`}
              >
                <span className="flex min-w-0 items-center gap-1.5">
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

                <span className="flex shrink-0 items-center gap-1">
                  {p.badge && (
                    <span className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold ${badgeStyle}`}>
                      {p.badge}
                    </span>
                  )}
                  <button
                    type="button"
                    aria-label={`${p.code} ${p.title} status help: ${p.desc}`}
                    aria-expanded={isOpen}
                    title={p.desc}
                    onClick={() => { setOpenHelp((prev) => (prev === p.code ? null : p.code)); }}
                    onBlur={() => { setOpenHelp((prev) => (prev === p.code ? null : prev)); }}
                    className="rounded-full p-0.5 text-current opacity-65 transition-opacity hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    <HelpCircle className="h-3 w-3" aria-hidden="true" />
                  </button>
                </span>

                <div
                  role="tooltip"
                  className={`pointer-events-none absolute left-0 top-full z-40 mt-1.5 w-60 rounded-[6px] border border-outline-strong bg-surface p-2.5 text-[11px] leading-snug text-on-surface shadow-md transition-opacity duration-150 ${
                    isOpen
                      ? "opacity-100"
                      : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
                  }`}
                >
                  <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-primary">
                    {p.code} · {statusNote}
                  </p>
                  <p className="mt-1 text-surface-secondary">{p.desc}</p>
                </div>
              </div>
            );
          })}
        </div>

        <div className="group relative hidden shrink-0 sm:block">
          <button
            type="button"
            aria-label="Workflow progress indicator help"
            aria-expanded={openHelp === "strip"}
            title="Non-clickable workflow stage progress. Use the left sidebar to switch screens."
            onClick={() => { setOpenHelp((prev) => (prev === "strip" ? null : "strip")); }}
            onBlur={() => { setOpenHelp((prev) => (prev === "strip" ? null : prev)); }}
            className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-outline bg-canvas text-surface-muted hover:border-outline-strong hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary"
          >
            <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <div
            role="tooltip"
            className={`pointer-events-none absolute right-0 top-full z-40 mt-1.5 w-64 rounded-[6px] border border-outline-strong bg-surface p-2.5 text-[11px] leading-snug text-on-surface shadow-md transition-opacity duration-150 ${
              openHelp === "strip"
                ? "opacity-100"
                : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
            }`}
          >
            <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-primary">
              5-Pillar Progress Strip
            </p>
            <p className="mt-1 text-surface-secondary">
              Shows live case stage status (Completed, Active, Hold, or Locked). Use the left sidebar to switch workflow screens.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
