import { CaseWorkspacePage } from "@/components/layout/CaseWorkspacePage";

export default async function EvidencePriorityPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <CaseWorkspacePage caseId={id} screen="evidence-priority" />;
}
