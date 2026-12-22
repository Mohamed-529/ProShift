import type { NextRequest } from "next/server";
import { z } from "zod";
import { getDb } from "@/backend/db";
import { ApiError } from "@/backend/errors";
import { withAuthRoute } from "@/backend/http";
import {
  dispatchRecoveryPackToErpSandbox,
  listErpDispatches,
} from "@/backend/services/erp-dispatch-service";

const DispatchBodySchema = z
  .object({
    receiptId: z.string().min(1).max(120).optional(),
    idempotencyKey: z.string().min(1).max(120).optional(),
  })
  .strict();

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return withAuthRoute(req, "CASE_READ", async ({ session }) => {
    const { id } = await ctx.params;
    const db = await getDb();
    const items = await listErpDispatches(db, session, id);
    return { data: items };
  });
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return withAuthRoute(req, "DECISION_EXECUTE", async ({ session }) => {
    const { id } = await ctx.params;
    const raw: unknown = await req.json().catch(() => ({}));
    const parsed = DispatchBodySchema.safeParse(raw);
    if (!parsed.success) {
      throw new ApiError(
        400,
        "INVALID_DISPATCH_REQUEST",
        "Only receiptId and idempotencyKey are accepted; custom destination URLs are forbidden."
      );
    }
    const db = await getDb();
    const result = await dispatchRecoveryPackToErpSandbox(db, session, {
      caseId: id,
      receiptId: parsed.data.receiptId,
      idempotencyKey: parsed.data.idempotencyKey,
    });
    return { data: result };
  });
}
