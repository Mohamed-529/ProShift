import type { NextRequest } from "next/server";
import { parseJsonBody, withAuthRoute } from "@/backend/http";
import { ApproveCaseSchema } from "@/backend/schemas";
import { approveCaseDecision } from "@/backend/services/approval-service";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return withAuthRoute(req, "DECISION_APPROVE", async ({ db, session }) => {
    const body = await parseJsonBody(req, ApproveCaseSchema);
    const res = await approveCaseDecision(db, session, {
      caseId: id,
      supplierId: body.supplierId,
      expectedVersion: body.expectedVersion,
      reason: body.reason,
      elapsedHours: body.elapsedHours,
      timestampIso: body.timestampIso,
      approvedStrategy: body.approvedStrategy,
      approvedExpediteUnits: body.approvedExpediteUnits,
      idempotencyKey: body.idempotencyKey ?? req.headers.get("x-idempotency-key") ?? undefined,
    });
    return { data: res };
  });
}
