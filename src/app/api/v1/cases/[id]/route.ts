import type { NextRequest } from "next/server";
import { parseJsonBody, withAuthRoute } from "@/backend/http";
import { MongoRepository } from "@/backend/repositories";
import { PatchCaseSchema } from "@/backend/schemas";

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return withAuthRoute(req, "CASE_READ", async ({ db, session }) => {
    const repo = new MongoRepository(db);
    const item = await repo.getCase(session.orgId, id);
    return { data: item };
  });
}

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return withAuthRoute(req, "CASE_WRITE", async ({ db, session }) => {
    const body = await parseJsonBody(req, PatchCaseSchema);
    const repo = new MongoRepository(db);
    const updated = await repo.updateCaseOptimistic(session.orgId, id, body.expectedVersion, {
      title: body.title,
      updatedAtIso: new Date().toISOString(),
    });
    return { data: updated };
  });
}
