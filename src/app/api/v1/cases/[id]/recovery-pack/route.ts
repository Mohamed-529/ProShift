import type { NextRequest } from "next/server";
import { z } from "zod";
import { ApiError } from "@/backend/errors";
import { withAuthRoute } from "@/backend/http";
import {
  generateRecoveryPack,
  listRecoveryPacksForCase,
} from "@/backend/services/recovery-pack-service";

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return withAuthRoute(req, "CASE_READ", async ({ db, session }) => {
    const items = await listRecoveryPacksForCase(db, session.orgId, id);
    return { data: { items } };
  });
}

const CreateRecoveryPackSchema = z
  .object({
    supplierId: z.string().min(2).max(40).optional(),
    strategy: z
      .enum(["ACCEPT_DELAY", "EXPEDITE_ALL", "MINIMUM_SAFE_BRIDGE", "CUSTOM_QUANTITY"])
      .optional(),
    customExpediteQty: z.number().int().nonnegative().optional(),
    expeditePremiumPerUnit: z.number().nonnegative().optional(),
    expeditedArrivalHours: z.number().nonnegative().optional(),
    fixedExpediteCost: z.number().nonnegative().optional(),
    elapsedHours: z.number().nonnegative().optional(),
    isSimulationOnly: z.boolean().optional(),
    idempotencyKey: z.string().min(4).max(120).optional(),
  })
  .strict();

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return withAuthRoute(req, "ANALYZE_RUN", async ({ db, session }) => {
    const contentLength = Number(req.headers.get("content-length") ?? "0");
    if (contentLength > 2 * 1024 * 1024) {
      throw new ApiError(413, "PAYLOAD_TOO_LARGE", "Request body exceeds 2 MB limit.");
    }
    const rawText = await req.text();
    if (Buffer.byteLength(rawText, "utf8") > 2 * 1024 * 1024) {
      throw new ApiError(413, "PAYLOAD_TOO_LARGE", "Request body exceeds 2 MB limit.");
    }
    let body: z.infer<typeof CreateRecoveryPackSchema> = {};
    if (rawText.trim() !== "") {
      let raw: unknown;
      try {
        raw = JSON.parse(rawText);
      } catch {
        throw new ApiError(400, "INVALID_JSON", "Request body must be valid JSON.");
      }
      body = CreateRecoveryPackSchema.parse(raw);
    }
    const headerIdem = req.headers.get("idempotency-key")?.trim();
    const stored = await generateRecoveryPack(db, session, {
      caseId: id,
      ...body,
      idempotencyKey: body.idempotencyKey ?? (headerIdem || undefined),
    });
    return { data: stored, status: 201 };
  });
}
