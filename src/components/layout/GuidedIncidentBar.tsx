"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Compass, RotateCcw, X } from "lucide-react";
import type { CaseDocument, PlatformRole } from "@/lib/api/types";

interface GuidedStep {
  num: string;
  title: string;
  detail: string;
  pathSuffix: string;
  targetControlHint: string;
  suggestedRole?: PlatformRole;
}

const GUIDED_STEPS: readonly GuidedStep[] = [
  {
    num: "01",
    title: "Discover the risk",
    detail: "Chennai plant, 5,000 units, 120h runway before stockout.",
    pathSuffix: "",
    targetControlHint: "Review Inventory Runway & 18h Decision Cutoff",
  },
  {
    num: "02",
    title: "Prioritize the evidence",
    detail: "Rank missing proof: Supplier C capacity proof = ₹6,90,000 expected VoI.",
    pathSuffix: "/evidence-priority",
    targetControlHint: "Select Supplier C VoI option & inspect bilingual request",
  },
  {
    num: "03",
    title: "Beat the deadline",
    detail: "18h safe cutoff active. Switch to Procurement Manager to approve Supplier B.",
    pathSuffix: "/approval",
    targetControlHint: "Switch role -> Procurement Manager -> Approve Supplier B",
    suggestedRole: "PROCUREMENT_MANAGER",
  },
  {
    num: "04",
    title: "Challenge the approval",
    detail: "Trigger the 7-day Ennore Port delay to pause in REVIEW_HOLD, then verify as Quality Lead.",
    pathSuffix: "/review-hold",
    targetControlHint: "Simulate Late Email -> Switch to Quality Lead -> Verify",
    suggestedRole: "QUALITY_LEAD",
  },
  {
    num: "05",
    title: "Witness automatic reopening",
    detail: "Inspect broken dependency and automatic INVALIDATED_REOPENED transition.",
    pathSuffix: "/reopening",
    targetControlHint: "Review Reopening Cascade -> Review Financial Impact",
  },
  {
    num: "06",
    title: "Rescue production",
    detail: "Compare 2,000 -> 2,167 -> 2,334 -> 2,400 -> 5,000 emergency units vs safety margin.",
    pathSuffix: "/impact-audit",
    targetControlHint: "Test Rescue Slider (2,334 min safe) -> Approve Selected",
    suggestedRole: "PROCUREMENT_MANAGER",
  },
  {
    num: "07",
    title: "Prove the decision",
    detail: "Generate Recovery Pack, verify SHA-256 receipt, and test optional ERP Sandbox Dispatch (52h downtime avoided, ₹23,66,600 savings, 53.32% fewer expedited units).",
    pathSuffix: "/recovery-pack",
    targetControlHint: "Verify Integrity -> ERP Sandbox Integration -> Download PDF",
  },
];

const STORAGE_ACTIVE_KEY = "proofshift_guided_active";
const STORAGE_STEP_KEY = "proofshift_guided_step";

export function GuidedIncidentBar({
  caseDoc,
  currentRole,
  onSwitchRole,
  onRestartDemo,
}: {
  caseDoc: CaseDocument;
  currentRole: PlatformRole;
  onSwitchRole?: ((role: PlatformRole) => Promise<unknown>) | undefined;
  onRestartDemo?: (() => Promise<unknown>) | undefined;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [active, setActive] = useState(false);
  const [stepIdx, setStepIdx] = useState(0);
  const [switchingRole, setSwitchingRole] = useState(false);

  useEffect(() => {
    const queryGuided = searchParams.get("guided") === "1";
    const storedActive = typeof window !== "undefined" && window.sessionStorage.getItem(STORAGE_ACTIVE_KEY) === "1";
    const storedStep = typeof window !== "undefined" ? Number(window.sessionStorage.getItem(STORAGE_STEP_KEY) ?? "0") : 0;
    if (queryGuided) {
      setActive(true);
      if (typeof window !== "undefined") {
        window.sessionStorage.setItem(STORAGE_ACTIVE_KEY, "1");
      }
    } else if (storedActive) {
      setActive(true);
    }
    if (Number.isInteger(storedStep) && storedStep >= 0 && storedStep < GUIDED_STEPS.length) {
      setStepIdx(storedStep);
    }
  }, [searchParams]);

  const updateStep = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(GUIDED_STEPS.length - 1, nextIdx));
    setStepIdx(clamped);
    if (typeof window !== "undefined") {
      window.sessionStorage.setItem(STORAGE_STEP_KEY, String(clamped));
    }
    const target = GUIDED_STEPS[clamped];
    if (target) {
      const targetPath = `/cases/${caseDoc.caseId}${target.pathSuffix}`;
      if (pathname !== targetPath) {
        router.push(`${targetPath}?guided=1`);
      }
    }
  };

  const exitGuided = () => {
    setActive(false);
    if (typeof window !== "undefined") {
      window.sessionStorage.setItem(STORAGE_ACTIVE_KEY, "0");
    }
  };

  const resumeGuided = () => {
    setActive(true);
    if (typeof window !== "undefined") {
      window.sessionStorage.setItem(STORAGE_ACTIVE_KEY, "1");
    }
  };

  const step = GUIDED_STEPS[stepIdx] ?? {
    num: "01",
    title: "Discover the risk",
    detail: "Chennai plant, 5,000 units, 120h runway before stockout.",
    pathSuffix: "",
    targetControlHint: "Review Inventory Runway & 18h Decision Cutoff",
  };
  const isStateReadyForStep =
    step.num === "03"
      ? caseDoc.state === "APPROVED" || caseDoc.state === "EXECUTED" || caseDoc.state === "REVIEW_HOLD" || caseDoc.state === "INVALIDATED_REOPENED"
      : step.num === "04"
        ? caseDoc.state === "REVIEW_HOLD" || caseDoc.state === "INVALIDATED_REOPENED"
        : true;

  if (!active) {
    return (
      <div className="mb-3 flex items-center justify-end">
        <button
          type="button"
          onClick={resumeGuided}
          className="inline-flex items-center gap-1.5 rounded-[6px] border border-outline bg-surface px-2.5 py-1 font-mono text-[11px] font-medium text-primary transition-colors duration-150 hover:bg-surface-raised motion-reduce:transition-none"
        >
          <Compass className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Resume Guided Mode</span>
        </button>
      </div>
    );
  }

  return (
    <aside
      aria-label="Guided Incident Mode"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") {
          e.preventDefault();
          updateStep(stepIdx + 1);
        } else if (e.key === "ArrowLeft") {
          e.preventDefault();
          updateStep(stepIdx - 1);
        } else if (e.key === "Escape") {
          e.preventDefault();
          exitGuided();
        }
      }}
      className="mb-4 rounded-[8px] border border-[#0F4C5C]/30 bg-surface p-3 shadow-xs transition-all duration-200 motion-reduce:transition-none"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded bg-[#0F4C5C] px-2 py-0.5 font-mono text-[10px] font-semibold text-white">
            <Compass className="h-3 w-3" aria-hidden="true" />
            GUIDED {step.num}/07
          </span>
          <strong className="text-[13px] font-semibold text-on-surface">{step.title}</strong>
          <span className="text-[12px] text-surface-secondary">{step.detail}</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {step.suggestedRole && currentRole !== step.suggestedRole && onSwitchRole && (
            <button
              type="button"
              disabled={switchingRole}
              onClick={() => {
                const targetRole = step.suggestedRole;
                if (!targetRole) return;
                setSwitchingRole(true);
                void onSwitchRole(targetRole).finally(() => {
                  setSwitchingRole(false);
                });
              }}
              className="rounded border border-[#D95D39]/50 bg-[#FFF1E6] px-2 py-1 font-mono text-[11px] font-semibold text-[#C14D17] hover:bg-[#FFE4CC] disabled:opacity-50"
            >
              {switchingRole ? "Switching..." : `Switch to ${step.suggestedRole}`}
            </button>
          )}

          <button
            type="button"
            disabled={stepIdx === 0}
            onClick={() => { updateStep(stepIdx - 1); }}
            className="rounded border border-outline bg-canvas px-2.5 py-1 text-[11px] font-medium text-on-surface hover:bg-surface-raised disabled:opacity-40"
          >
            Back
          </button>
          <button
            type="button"
            disabled={stepIdx >= GUIDED_STEPS.length - 1}
            onClick={() => { updateStep(stepIdx + 1); }}
            className="rounded bg-[#0F4C5C] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#0B3A47] disabled:opacity-40"
          >
            Next
          </button>
          {onRestartDemo && (
            <button
              type="button"
              onClick={() => {
                setStepIdx(0);
                if (typeof window !== "undefined") {
                  window.sessionStorage.setItem(STORAGE_STEP_KEY, "0");
                }
                void onRestartDemo();
              }}
              title="Restart isolated demo"
              className="inline-flex items-center gap-1 rounded border border-outline bg-canvas px-2 py-1 text-[11px] text-surface-secondary hover:bg-surface-raised hover:text-on-surface"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span className="hidden sm:inline">Restart</span>
            </button>
          )}
          <button
            type="button"
            onClick={exitGuided}
            aria-label="Exit guided mode"
            className="inline-flex items-center gap-1 rounded border border-outline bg-canvas px-2 py-1 text-[11px] text-surface-secondary hover:bg-surface-raised hover:text-on-surface"
          >
            <X className="h-3 w-3" aria-hidden="true" />
            <span>Exit</span>
          </button>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-outline pt-2 text-[11px]">
        <div className="flex items-center gap-2 font-mono">
          <span className={isStateReadyForStep ? "text-[#15803D]" : "text-[#C14D17]"}>
            {isStateReadyForStep ? "✓ State ready" : "• Action required:"}
          </span>
          <Link
            href={`/cases/${caseDoc.caseId}${step.pathSuffix}?guided=1`}
            className="text-primary underline-offset-2 hover:underline"
          >
            {step.targetControlHint}
          </Link>
        </div>
        <span className="font-mono text-[10px] text-surface-muted">
          Case: {caseDoc.state} · Role: {currentRole}
        </span>
      </div>
    </aside>
  );
}
