import type { NextRequest } from "next/server";
import { parseJsonBody, withAuthRoute } from "@/backend/http";
import { VerifyEvidenceSchema } from "@/backend/schemas";
import { verifyOrRejectEvidence } from "@/backend/services/evidence-service";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string; evidenceId: string }> }
) {
  const { id, evidenceId } = await context.params;
  return withAuthRoute(req, "EVIDENCE_VERIFY", async ({ db, session }) => {
    const body = await parseJsonBody(req, VerifyEvidenceSchema);
    const res = await verifyOrRejectEvidence(db, session, {
      caseId: id,
      evidenceId,
      decision: "VERIFY",
      reason: body.reason,
      elapsedHours: body.elapsedHours,
      timestampIso: body.timestampIso,
      idempotencyKey: body.idempotencyKey ?? req.headers.get("x-idempotency-key") ?? undefined,
    });
    return { data: res };
  });
}
