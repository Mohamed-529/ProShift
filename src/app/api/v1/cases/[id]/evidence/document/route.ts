import type { NextRequest } from "next/server";
import { ApiError } from "@/backend/errors";
import { withAuthRoute } from "@/backend/http";
import { ingestDocumentOrEmail } from "@/backend/services/evidence-service";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return withAuthRoute(req, "EVIDENCE_INGEST", async ({ db, session }) => {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      throw new ApiError(400, "MISSING_FILE", "Multipart form field 'file' is required.");
    }
    const useLiveGemini = form.get("useLiveGemini") === "true";
    const buf = Buffer.from(await file.arrayBuffer());
    const res = await ingestDocumentOrEmail(db, session, {
      caseId: id,
      filename: file.name,
      buffer: buf,
      useLiveGemini,
    });
    return { data: res, status: 201 };
  });
}
