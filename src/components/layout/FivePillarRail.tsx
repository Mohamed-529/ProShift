"use client";

import Link from "next/link";
import { Clock, FileCheck2, GitCompareArrows, Radar, ShieldCheck } from "lucide-react";
import type { CaseDocument, StoredEvidence } from "@/lib/api/types";

export type ScreenKey =
  | "desk"
  | "evidence-priority"
  | "approval"
  | "review-hold"
  | "reopening"
  | "impact-audit"
  | "recovery-pack";

export function FivePillarRail({
  caseId,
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

  const pillars = [
    {
      num: "01",
      title: "Evidence Intelligence",
      desc: "Rank missing facts by ₹ decision value",
      href: `/cases/${caseId}/evidence-priority`,
      icon: Radar,
      active: screen === "evidence-priority" || screen === "review-hold",
      badge: hasConflict ? "HOLD" : null,
      tone: hasConflict ? "critical" : "default",
    },
    {
      num: "02",
      title: "Decision Deadline",
      desc: "Track runway before fallback expires",
      href: `/cases/${caseId}`,
      icon: Clock,
      active: screen === "desk",
      badge: null,
      tone: "default",
    },
    {
      num: "03",
      title: "Self-Invalidating Approval",
      desc: "Reopen automatically when facts change",
      href:
        state === "INVALIDATED_REOPENED"
          ? `/cases/${caseId}/reopening`
          : `/cases/${caseId}/approval`,
      icon: GitCompareArrows,
      active: screen === "approval" || screen === "reopening" || screen === "review-hold",
      badge:
        state === "INVALIDATED_REOPENED"
          ? "REOPENED"
          : state === "APPROVED" || state === "EXECUTED"
            ? "APPROVED"
            : null,
      tone: state === "INVALIDATED_REOPENED" ? "critical" : state === "APPROVED" || state === "EXECUTED" ? "verified" : "default",
    },
    {
      num: "04",
      title: "Rescue Planner",
      desc: "Size split-delivery bridge quantities",
      href: `/cases/${caseId}/impact-audit`,
      icon: ShieldCheck,
      active: screen === "reopening" || screen === "impact-audit",
      badge: null,
      tone: "default",
    },
    {
      num: "05",
      title: "Verified Recovery Pack",
      desc: "Export PO draft, PDF & SHA-256 receipt",
      href: `/cases/${caseId}/recovery-pack`,
      icon: FileCheck2,
      active: screen === "recovery-pack",
      badge: state === "EXECUTED" ? "EXECUTED" : null,
      tone: state === "EXECUTED" ? "verified" : "default",
    },
  ] as const;

  return (
    <nav
      aria-label="Five-pillar workflow"
      className="border-b border-outline bg-surface px-4 py-2 sm:px-6"
    >
      <div className="mx-auto grid max-w-[1360px] grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-5">
        {pillars.map((p) => {
          const Icon = p.icon;
          return (
            <Link
              key={p.num}
              href={p.href}
              title={p.desc}
              className={`group flex items-center justify-between gap-2 rounded-[6px] border px-2.5 py-1.5 text-left transition-colors duration-150 ${
                p.active
                  ? "border-primary border-b-2 border-b-[#0F4C5C] bg-primary-container/70 text-on-primary-container"
                  : "border-transparent bg-canvas/70 text-surface-secondary hover:border-outline hover:bg-surface-raised hover:text-on-surface"
              }`}
            >
              <span className="flex min-w-0 items-center gap-2">
                <Icon
                  className={`h-3.5 w-3.5 shrink-0 ${p.active ? "text-primary" : "text-surface-muted"}`}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span className="min-w-0">
                  <span className="block truncate text-[11px] font-semibold leading-tight">
                    <span className="mr-1 font-mono text-[10px] opacity-75">{p.num}</span>
                    {p.title}
                  </span>
                </span>
              </span>
              {p.badge && (
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold ${
                    p.tone === "critical"
                      ? "bg-critical-container text-critical"
                      : p.tone === "verified"
                        ? "bg-success-container text-success"
                        : "bg-surface-raised text-surface-secondary"
                  }`}
                >
                  {p.badge}
                </span>
              )}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
