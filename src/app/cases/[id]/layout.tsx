import type { ReactNode } from "react";
import { WorkspaceProvider } from "@/components/layout/WorkspaceProvider";

export default async function CaseWorkspaceLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <WorkspaceProvider caseId={id}>{children}</WorkspaceProvider>;
}
