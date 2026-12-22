import type { NextRequest } from "next/server";
import { parseJsonBody, withAuthRoute } from "@/backend/http";
import { RejectCaseSchema } from "@/backend/schemas";
import { rejectCaseDecision } from "@/backend/services/approval-service";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return withAuthRoute(req, "DECISION_APPROVE", async ({ db, session }) => {
    const body = await parseJsonBody(req, RejectCaseSchema);
    const res = await rejectCaseDecision(db, session, {
      caseId: id,
      expectedVersion: body.expectedVersion,
      reason: body.reason,
      timestampIso: body.timestampIso,
    });
    return { data: res };
  });
}
