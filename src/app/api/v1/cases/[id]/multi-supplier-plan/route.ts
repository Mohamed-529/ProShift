import type { NextRequest } from "next/server";
import { z } from "zod";
import { withAuthRoute } from "@/backend/http";
import { computeCaseMultiSupplierPlan } from "@/backend/services/expansion-services";

const MultiSupplierQuerySchema = z.object({
  onlyEligible: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => (v === undefined ? true : v === "true")),
  includeCorridorWeatherDelay: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
});

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return withAuthRoute(req, "CASE_READ", async ({ db, session }) => {
    const raw: Record<string, string> = {};
    req.nextUrl.searchParams.forEach((v, k) => {
      if (v !== "") raw[k] = v;
    });
    const parsed = MultiSupplierQuerySchema.parse(raw);
    const data = await computeCaseMultiSupplierPlan(db, session, id, parsed);
    return { data };
  });
}
