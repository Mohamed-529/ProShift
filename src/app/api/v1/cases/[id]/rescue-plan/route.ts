import type { NextRequest } from "next/server";
import { z } from "zod";
import { withAuthRoute } from "@/backend/http";
import { computeRescuePlanForCase } from "@/backend/services/rescue-service";

const RescueQuerySchema = z.object({
  supplierId: z.string().min(2).max(40).optional(),
  overrideExpediteQty: z.coerce.number().int().optional(),
  expeditePremiumPerUnit: z.coerce.number().nonnegative().optional(),
  expeditedArrivalHours: z.coerce.number().nonnegative().optional(),
  fixedExpediteCost: z.coerce.number().nonnegative().optional(),
  additionalWaitingMinutes: z.coerce.number().nonnegative().optional(),
  availableEmergencyCapacityUnits: z.coerce.number().nonnegative().optional(),
  revisedArrivalHours: z.coerce.number().nonnegative().optional(),
  supplierLeadTimeHours: z.coerce.number().nonnegative().optional(),
  elapsedHours: z.coerce.number().nonnegative().optional(),
});

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return withAuthRoute(req, "CASE_READ", async ({ db, session }) => {
    const raw: Record<string, string> = {};
    req.nextUrl.searchParams.forEach((v, k) => {
      if (v !== "") raw[k] = v;
    });
    const parsed = RescueQuerySchema.parse(raw);
    const plan = await computeRescuePlanForCase(db, session, id, parsed.supplierId, {
      overrideExpediteQty: parsed.overrideExpediteQty,
      expeditePremiumPerUnit: parsed.expeditePremiumPerUnit,
      expeditedArrivalHours: parsed.expeditedArrivalHours,
      fixedExpediteCost: parsed.fixedExpediteCost,
      additionalWaitingMinutes: parsed.additionalWaitingMinutes,
      availableEmergencyCapacityUnits: parsed.availableEmergencyCapacityUnits,
      revisedArrivalHours: parsed.revisedArrivalHours,
      supplierLeadTimeHours: parsed.supplierLeadTimeHours,
      elapsedHours: parsed.elapsedHours,
    });
    return { data: plan };
  });
}
