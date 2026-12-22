import type { NextRequest } from "next/server";
import { withAuthRoute } from "@/backend/http";
import { getStoredRecoveryPack } from "@/backend/services/recovery-pack-service";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string; receiptId: string }> }
) {
  const { id, receiptId } = await context.params;
  return withAuthRoute(req, "CASE_READ", async ({ db, session }) => {
    const stored = await getStoredRecoveryPack(db, session.orgId, id, receiptId);
    return { data: stored };
  });
}
