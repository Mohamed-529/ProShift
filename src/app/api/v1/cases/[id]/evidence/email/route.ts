import type { NextRequest } from "next/server";
import { parseJsonBody, withAuthRoute } from "@/backend/http";
import { IngestRawTextSchema } from "@/backend/schemas";
import { ingestDocumentOrEmail } from "@/backend/services/evidence-service";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return withAuthRoute(req, "EVIDENCE_INGEST", async ({ db, session }) => {
    const body = await parseJsonBody(req, IngestRawTextSchema);
    const res = await ingestDocumentOrEmail(db, session, {
      caseId: id,
      filename: body.filename.endsWith(".eml") ? body.filename : `${body.filename}.eml`,
      buffer: Buffer.from(body.content, "utf8"),
      declaredType: "SUPPLIER_EMAIL",
      useLiveGemini: body.useLiveGemini,
      elapsedHours: body.elapsedHours,
      timestampIso: body.timestampIso,
    });
    return { data: res, status: 201 };
  });
}
