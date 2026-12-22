import type { NextRequest } from "next/server";
import { parseJsonBody, withAuthRoute } from "@/backend/http";
import { MongoRepository } from "@/backend/repositories";
import { IngestRawTextSchema } from "@/backend/schemas";
import { ingestDocumentOrEmail } from "@/backend/services/evidence-service";

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return withAuthRoute(req, "CASE_READ", async ({ db, session }) => {
    const repo = new MongoRepository(db);
    await repo.getCase(session.orgId, id);
    const [items, sourceDocuments] = await Promise.all([
      repo.listEvidence(session.orgId, id),
      repo.listSourceDocuments(session.orgId, id),
    ]);
    return { data: { items, sourceDocuments } };
  });
}

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return withAuthRoute(req, "EVIDENCE_INGEST", async ({ db, session }) => {
    const body = await parseJsonBody(req, IngestRawTextSchema);
    const res = await ingestDocumentOrEmail(db, session, {
      caseId: id,
      filename: body.filename,
      buffer: Buffer.from(body.content, "utf8"),
      declaredType: body.declaredType,
      useLiveGemini: body.useLiveGemini,
      elapsedHours: body.elapsedHours,
      timestampIso: body.timestampIso,
    });
    return { data: res, status: 201 };
  });
}
