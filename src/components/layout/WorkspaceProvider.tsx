"use client";

import { createContext, useContext, useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useAuthSession, type RolePermissions } from "@/hooks/useAuthSession";
import { clearWorkspaceCache, useCaseWorkspace, type CaseWorkspaceData } from "@/hooks/useCaseWorkspace";
import { api } from "@/lib/api/client";
import type { SessionUser } from "@/lib/api/types";
import { AuthAndDemoGate } from "@/components/demo/AuthAndDemoGate";
import { AppShell } from "@/components/layout/AppShell";
import { useOperationProgress } from "@/components/ui/OperationProgressProvider";
import { TelemetryBootOverlay } from "@/components/ui/TelemetryBootOverlay";

interface WorkspaceContextValue {
  caseId: string;
  user: SessionUser;
  permissions: RolePermissions;
  data: CaseWorkspaceData | null;
  loading: boolean;
  error: string | null;
  simElapsedHours: number;
  setSimElapsedHours: (h: number) => void;
  simulationTimestampIso: string | undefined;
  reload: (elapsedOverride?: number) => Promise<void>;
  applyHydratedWorkspace: (nextData: CaseWorkspaceData) => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function useWorkspaceContext(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error("useWorkspaceContext must be used inside WorkspaceProvider.");
  }
  return ctx;
}

export function WorkspaceProvider({
  caseId,
  children,
}: {
  caseId: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const {
    user,
    loading: authLoading,
    authError,
    permissions,
    signIn,
    enterDemo,
    switchDemoRole,
  } = useAuthSession();

  const workspace = useCaseWorkspace(caseId, Boolean(user));
  const { runOperation, startOperation, finishOperation } = useOperationProgress();

  useEffect(() => {
    const opId = `workspace-load:${caseId}`;
    if (workspace.loading) {
      startOperation(opId, "Refreshing workspace");
    } else {
      finishOperation(opId);
    }
    return () => { finishOperation(opId); };
  }, [caseId, workspace.loading, startOperation, finishOperation]);

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas p-6">
        <div className="w-full max-w-[540px]">
          <TelemetryBootOverlay caption="CALIBRATING RECOVERY TELEMETRY" />
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthAndDemoGate
        authError={authError}
        onEnterDemo={async (opts) => {
          const { demo } = await enterDemo(opts);
          if (demo.caseId !== caseId) {
            router.push(`/cases/${demo.caseId}`);
          }
        }}
        onSignIn={async (email, password) => {
          await signIn(email, password);
          await workspace.reload();
        }}
      />
    );
  }

  const handleResetDemo = async () => {
    await runOperation("reset-demo", "Resetting isolated demo", async () => {
      await api.resetDemoWorkspace();
      workspace.setSimElapsedHours(0);
      await workspace.reload(0);
    });
  };

  return (
    <WorkspaceContext.Provider
      value={{
        caseId,
        user,
        permissions,
        data: workspace.data,
        loading: workspace.loading,
        error: workspace.error,
        simElapsedHours: workspace.simElapsedHours,
        setSimElapsedHours: workspace.setSimElapsedHours,
        simulationTimestampIso: workspace.simulationTimestampIso,
        reload: workspace.reload,
        applyHydratedWorkspace: workspace.applyHydratedWorkspace,
      }}
    >
      <AppShell
        user={user}
        permissions={permissions}
        caseDoc={workspace.data?.caseDoc ?? null}
        evidence={workspace.data?.evidence ?? []}
        readyStatus={workspace.data?.readyStatus ?? null}
        simElapsedHours={workspace.simElapsedHours}
        isRefreshing={workspace.loading}
        onSwitchRole={async (role) => {
          await runOperation("switch-role", `Switching to ${role}`, async () => {
            await switchDemoRole(role);
            await workspace.reload();
          });
        }}
        onResetDemo={handleResetDemo}
        onSignOut={async () => {
          await api.logout().catch(() => undefined);
          clearWorkspaceCache();
          window.location.replace("/");
        }}
      >
        {children}
      </AppShell>
    </WorkspaceContext.Provider>
  );
}
