"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, Play, ShieldAlert, XCircle } from "lucide-react";
import type { CaseWorkspaceData } from "@/hooks/useCaseWorkspace";
import { formatTimestampShort } from "@/lib/format";
import { StatusBadge } from "@/components/ui/StatusBadge";

const CASCADE_STEPS = [
  { id: 1, ms: 0, title: "Revised evidence verified", detail: "168h (7 days) delivery verified against source email" },
  { id: 2, ms: 200, title: "Previous commitment superseded", detail: "Original 96h (4 days) commitment marked superseded" },
  { id: 3, ms: 400, title: "Affected decision identified", detail: "Dependency graph traced broken node to active approval" },
  { id: 4, ms: 600, title: "Arrival projection updated", detail: "98h → 170h immediate arrival (+72h delay)" },
  { id: 5, ms: 800, title: "Production downtime recalculated", detail: "0h → 50h downtime (2,083 unit shortage)" },
  { id: 6, ms: 1000, title: "Approval invalidated & reopened", detail: "Previous plan invalidated; fresh human decision required" },
];

export function ReopeningCascadeView({ data }: { data: CaseWorkspaceData }) {
  const { caseDoc, snapshots, auditEvents, evidence } = data;
  const [stepIndex, setStepIndex] = useState<number>(6);
  const [replaying, setReplaying] = useState(false);

  const invalidatedSnap = snapshots.find((s) => s.status === "INVALIDATED") ?? null;
  const invalidationEvent = [...auditEvents]
    .reverse()
    .find((e) => e.toState === "INVALIDATED_REOPENED");
  const verified168 = evidence.find((e) => e.field === "deliveryHours" && e.status === "VERIFIED");

  const runReplay = () => {
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      setStepIndex(6);
      return;
    }
    setReplaying(true);
    setStepIndex(1);
    const timers: number[] = [];
    for (let i = 2; i <= 6; i += 1) {
      timers.push(
        window.setTimeout(() => {
          setStepIndex(i);
          if (i === 6) setReplaying(false);
        }, (i - 1) * 200)
      );
    }
    return () => { timers.forEach((t) => { window.clearTimeout(t); }); };
  };

  useEffect(() => {
    if (caseDoc.state === "INVALIDATED_REOPENED") {
      return runReplay();
    }
    setStepIndex(6);
  }, [caseDoc.state]);

  return (
    <div className="space-y-6">
      <header className="rounded-[10px] border border-critical/35 bg-surface p-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
          <div>
            <div className="flex items-center gap-2">
              <StatusBadge label={caseDoc.state} />
              {invalidatedSnap && (
                <StatusBadge label={`${invalidatedSnap.snapshotId} INVALIDATED`} tone="critical" />
              )}
            </div>
            <h1 className="mt-2 text-[28px] font-semibold leading-[34px] text-on-surface">
              The evidence changed. Approval reopened.
            </h1>
            <p className="mt-1.5 text-[15px] text-surface-secondary">
              {invalidationEvent?.reason ??
                "The delivery commitment changed from 4 to 7 days. The previous recovery plan is no longer valid."}
            </p>
          </div>
          <button
            type="button"
            disabled={replaying}
            onClick={() => runReplay()}
            className="inline-flex shrink-0 items-center gap-2 rounded-[6px] border border-outline-strong bg-surface-raised px-4 py-2 text-[13px] font-medium text-on-surface hover:bg-outline disabled:opacity-50"
          >
            <Play className="h-4 w-4 text-primary" aria-hidden="true" />
            <span>{replaying ? "Replaying cascade..." : "Replay Automation Sequence"}</span>
          </button>
        </div>

        {/* 1.2-Second Controlled Visual Cascade */}
        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          <div
            className={`rounded-[8px] border p-4 transition-all duration-200 ${
              stepIndex >= 2
                ? "border-critical/40 bg-critical-container"
                : "border-outline bg-surface-raised"
            }`}
          >
            <div className="text-[11px] font-semibold uppercase tracking-wider text-surface-muted">
              Original Commitment
            </div>
            <div className="mt-1 font-mono text-[20px] font-semibold line-through text-critical tabular-nums">
              96h (4 days)
            </div>
            <div className="mt-1 text-[12px] text-on-critical-container">Superseded by revised evidence</div>
          </div>

          <div
            className={`rounded-[8px] border p-4 transition-all duration-200 ${
              stepIndex >= 4
                ? "border-success/40 bg-success-container"
                : "border-outline bg-surface-raised"
            }`}
          >
            <div className="text-[11px] font-semibold uppercase tracking-wider text-surface-muted">
              Verified Delivery Update
            </div>
            <div className="mt-1 font-mono text-[20px] font-semibold text-success tabular-nums">
              {verified168 ? `${String(verified168.value)}h` : "168h"} (7 days)
            </div>
            <div className="mt-1 text-[12px] text-on-success-container">
              Arrival {stepIndex >= 4 ? "98h → 170h" : "Recalculating..."}
            </div>
          </div>

          <div
            className={`rounded-[8px] border p-4 transition-all duration-200 ${
              stepIndex >= 6
                ? "border-critical/50 bg-critical-container"
                : "border-outline bg-surface-raised"
            }`}
          >
            <div className="text-[11px] font-semibold uppercase tracking-wider text-surface-muted">
              Approval & Impact
            </div>
            <div className="mt-1 font-mono text-[20px] font-semibold text-critical tabular-nums">
              {stepIndex >= 5 ? "0h → 50h downtime" : "Evaluating..."}
            </div>
            <div className="mt-1 text-[12px] text-on-critical-container">
              {stepIndex >= 6 ? "Previous approval invalidated" : "Tracing dependency..."}
            </div>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            href={`/cases/${caseDoc.caseId}/impact-audit`}
            className="inline-flex items-center gap-2 rounded-[6px] bg-primary px-4 py-2 text-[14px] font-medium text-on-primary hover:bg-primary-hover"
          >
            <span>Review financial impact</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
          <Link
            href={`/cases/${caseDoc.caseId}/review-hold`}
            className="inline-flex items-center gap-2 rounded-[6px] border border-outline-strong bg-surface px-4 py-2 text-[14px] font-medium text-on-surface hover:bg-surface-raised"
          >
            <span>Inspect affected evidence</span>
          </Link>
        </div>
      </header>

      {/* Automated Event Stepper */}
      <section className="rounded-[10px] border border-outline bg-surface p-6">
        <h2 className="text-[18px] font-semibold text-on-surface">
          Invalidation & Reopening Sequence
        </h2>
        <p className="mt-1 text-[13px] text-surface-secondary">
          Presentation-only replay of backend-recorded state transitions (replay never repeats writes).
        </p>

        <ol className="mt-4 space-y-3">
          {CASCADE_STEPS.map((st) => {
            const active = stepIndex >= st.id;
            const isFinal = st.id === 6;
            return (
              <li
                key={st.id}
                className={`flex items-start gap-3 rounded-[8px] border p-3.5 transition-all duration-200 ${
                  active
                    ? isFinal
                      ? "border-critical/40 bg-critical-container/50"
                      : "border-outline-strong bg-surface-raised/60"
                    : "border-outline bg-surface opacity-45"
                }`}
              >
                {isFinal ? (
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-critical" aria-hidden="true" />
                ) : active ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
                ) : (
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-surface-muted" aria-hidden="true" />
                )}
                <div className="flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[14px] font-medium text-on-surface">{st.title}</span>
                    <span className="font-mono text-[11px] text-surface-muted">
                      {invalidationEvent ? formatTimestampShort(invalidationEvent.timestampIso) : `Step ${st.id}/6`}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[13px] text-surface-secondary">{st.detail}</p>
                </div>
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}
