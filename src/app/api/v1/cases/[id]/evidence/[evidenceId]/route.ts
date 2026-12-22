import type { NextRequest } from "next/server";
import { withAuthRoute } from "@/backend/http";
import { MongoRepository } from "@/backend/repositories";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string; evidenceId: string }> }
) {
  const { id, evidenceId } = await context.params;
  return withAuthRoute(req, "CASE_READ", async ({ db, session }) => {
    const repo = new MongoRepository(db);
    const ev = await repo.getEvidence(session.orgId, id, evidenceId);
    return { data: ev };
  });
}
