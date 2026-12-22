import type { NextRequest } from "next/server";
import { parseJsonBody, withAuthRoute } from "@/backend/http";
import { ExecuteCaseSchema } from "@/backend/schemas";
import { executeCaseDecision } from "@/backend/services/approval-service";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return withAuthRoute(req, "DECISION_EXECUTE", async ({ db, session }) => {
    const body = await parseJsonBody(req, ExecuteCaseSchema);
    const res = await executeCaseDecision(db, session, {
      caseId: id,
      expectedVersion: body.expectedVersion,
      reason: body.reason,
      timestampIso: body.timestampIso,
      idempotencyKey: body.idempotencyKey ?? req.headers.get("x-idempotency-key") ?? undefined,
    });
    return { data: res };
  });
}
