import type { NextRequest } from "next/server";
import { parseJsonBody, withAuthRoute } from "@/backend/http";
import { EvidenceRequestDraftSchema } from "@/backend/schemas";
import { generateCaseEvidenceRequest } from "@/backend/services/decision-service";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return withAuthRoute(req, "ANALYZE_RUN", async ({ db, session }) => {
    let language: "EN" | "TA" = "EN";
    try {
      const body = await parseJsonBody(req, EvidenceRequestDraftSchema);
      language = body.language;
    } catch {
      // default EN
    }
    const draft = await generateCaseEvidenceRequest(db, session, id, language);
    return { data: { draft } };
  });
}
