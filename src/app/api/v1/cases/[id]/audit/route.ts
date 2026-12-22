import type { NextRequest } from "next/server";
import { withAuthRoute } from "@/backend/http";
import { MongoRepository } from "@/backend/repositories";

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return withAuthRoute(req, "AUDIT_READ", async ({ db, session }) => {
    const repo = new MongoRepository(db);
    await repo.getCase(session.orgId, id);
    const events = await repo.listAuditEvents(session.orgId, id);
    return { data: { events } };
  });
}
