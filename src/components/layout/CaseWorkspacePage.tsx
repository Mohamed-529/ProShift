"use client";

import { Component, type ErrorInfo, type ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import { useWorkspaceContext } from "@/components/layout/WorkspaceProvider";
import { RecoveryDeskView } from "@/components/recovery/RecoveryDeskView";
import { EvidencePriorityView } from "@/components/evidence/EvidencePriorityView";
import { ApprovalGraphView } from "@/components/graph/ApprovalGraphView";
import { EmailReviewHoldView } from "@/components/evidence/EmailReviewHoldView";
import { ReopeningCascadeView } from "@/components/audit/ReopeningCascadeView";
import { ImpactAuditView } from "@/components/impact/ImpactAuditView";
import { VerifiedRecoveryPackView } from "@/components/pack/VerifiedRecoveryPackView";

export type ScreenKind =
  | "desk"
  | "evidence-priority"
  | "approval"
  | "review-hold"
  | "reopening"
  | "impact-audit"
  | "recovery-pack";

class ScreenErrorBoundary extends Component<
  { children: ReactNode },
  { error: Error | null }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[ScreenErrorBoundary]", error.message, info.componentStack);
  }
  override render() {
    if (this.state.error) {
      return (
        <div className="rounded-[10px] border border-critical bg-critical-container p-6 text-on-critical-container">
          <h2 className="font-semibold">UI Render Error</h2>
          <pre className="mt-2 whitespace-pre-wrap text-[12px]">{this.state.error.stack ?? this.state.error.message}</pre>
        </div>
      );
    }
    return this.props.children;
  }
}

const LOADING_LABELS: Record<ScreenKind, string> = {
  desk: "Loading recovery desk...",
  "evidence-priority": "Reviewing supplier evidence...",
  approval: "Loading dependency graph...",
  "review-hold": "Checking supplier communications...",
  reopening: "Evaluating approval state...",
  "impact-audit": "Retrieving approval history...",
  "recovery-pack": "Loading recovery pack receipt...",
};

export function CaseWorkspacePage({
  screen,
}: {
  caseId: string;
  screen: ScreenKind;
}) {
  const workspace = useWorkspaceContext();

  if (workspace.loading && !workspace.data) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between rounded-[10px] border border-outline bg-surface p-5">
          <div className="space-y-2">
            <div className="ps-skeleton h-3 w-40 rounded" />
            <div className="ps-skeleton h-7 w-72 rounded" />
            <p className="text-[12px] text-surface-secondary">{LOADING_LABELS[screen]}</p>
          </div>
          <div className="ps-skeleton h-10 w-36 rounded-[6px]" />
        </div>
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="ps-skeleton h-44 rounded-[10px] border border-outline lg:col-span-2" />
          <div className="ps-skeleton h-44 rounded-[10px] border border-outline" />
        </div>
      </div>
    );
  }

  if (workspace.error || !workspace.data) {
    return (
      <div className="rounded-[10px] border border-critical bg-critical-container p-6 text-on-critical-container">
        <p className="font-medium">Unable to load case workspace</p>
        <p className="mt-1 text-[13px]">{workspace.error ?? "No data returned."}</p>
        <button
          type="button"
          onClick={() => void workspace.reload()}
          className="mt-4 inline-flex items-center gap-1.5 rounded-[6px] bg-surface px-3 py-1.5 text-[13px] font-medium text-on-surface"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Retry</span>
        </button>
      </div>
    );
  }

  return (
    <ScreenErrorBoundary>
      <div key={screen} className="ps-reveal-item">
        {screen === "desk" && (
          <RecoveryDeskView
            data={workspace.data}
            permissions={workspace.permissions}
            onReload={workspace.reload}
          />
        )}
        {screen === "evidence-priority" && (
          <EvidencePriorityView
            data={workspace.data}
            permissions={workspace.permissions}
          />
        )}
        {screen === "approval" && (
          <ApprovalGraphView
            data={workspace.data}
            permissions={workspace.permissions}
            simulationTimestampIso={workspace.simulationTimestampIso}
            simElapsedHours={workspace.simElapsedHours}
            onReload={workspace.reload}
          />
        )}
        {screen === "review-hold" && (
          <EmailReviewHoldView
            data={workspace.data}
            permissions={workspace.permissions}
            simulationTimestampIso={workspace.simulationTimestampIso}
            simElapsedHours={workspace.simElapsedHours}
            setSimElapsedHours={workspace.setSimElapsedHours}
            onReload={workspace.reload}
          />
        )}
        {screen === "reopening" && (
          <ReopeningCascadeView data={workspace.data} />
        )}
        {screen === "impact-audit" && (
          <ImpactAuditView
            data={workspace.data}
            permissions={workspace.permissions}
            simulationTimestampIso={workspace.simulationTimestampIso}
            simElapsedHours={workspace.simElapsedHours}
            onReload={workspace.reload}
          />
        )}
        {screen === "recovery-pack" && (
          <VerifiedRecoveryPackView
            data={workspace.data}
            permissions={workspace.permissions}
          />
        )}
      </div>
    </ScreenErrorBoundary>
  );
}
