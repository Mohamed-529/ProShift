import type { NextRequest } from "next/server";
import { z } from "zod";
import { getDb } from "@/backend/db";
import { ApiError } from "@/backend/errors";
import { withAuthRoute } from "@/backend/http";
import { simulateCaseFragility } from "@/backend/services/fragility-service";

const FragilityRequestSchema = z
  .object({
    supplierId: z.string().min(1).max(64).optional(),
    elapsedHours: z.number().min(0).max(1000).optional(),
    perturbations: z
      .object({
        delayDeltaHours: z.number().min(-200).max(1000).optional(),
        capacityDeltaPct: z.number().min(-100).max(500).optional(),
        freightPremiumDelta: z.number().min(-10000).max(100000).optional(),
        consumptionDeltaPct: z.number().min(-100).max(500).optional(),
        approvalDeltaHours: z.number().min(-24).max(200).optional(),
        overrideExpediteUnits: z.number().int().min(0).max(1_000_000).optional(),
        simulateCertExpiry: z.boolean().optional(),
        simulateContradiction: z.boolean().optional(),
        simulateDowntimeRatePerHour: z.number().positive().max(100_000_000).optional(),
      })
      .strict(),
  })
  .strict();

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return withAuthRoute(req, "CASE_READ", async ({ session }) => {
    const { id } = await ctx.params;
    const raw: unknown = await req.json().catch(() => null);
    const parsed = FragilityRequestSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ApiError(400, "INVALID_FRAGILITY_INPUT", "Invalid fragility perturbation parameters.");
    }
    const db = await getDb();
    const result = await simulateCaseFragility(db, session, {
      caseId: id,
      supplierId: parsed.data.supplierId,
      elapsedHours: parsed.data.elapsedHours,
      perturbations: parsed.data.perturbations,
    });
    return { data: result };
  });
}
