import type { NextRequest } from "next/server";
import { z } from "zod";
import { parseJsonBody, withAuthRoute } from "@/backend/http";
import type { RecoveryPackDocument } from "@/domain/recovery-pack";
import { verifyRecoveryPackReceipt } from "@/backend/services/recovery-pack-service";

const VerifySchema = z
  .object({
    receiptId: z.string().min(3).max(80),
    document: z.record(z.string(), z.unknown()).optional(),
    providedDigest: z.string().length(64).optional(),
  })
  .strict();

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return withAuthRoute(req, "CASE_READ", async ({ db, session }) => {
    const body = await parseJsonBody(req, VerifySchema);
    const res = await verifyRecoveryPackReceipt(db, session.orgId, id, {
      receiptId: body.receiptId,
      document: body.document as RecoveryPackDocument | undefined,
      providedDigest: body.providedDigest,
    });
    return { data: res };
  });
}
