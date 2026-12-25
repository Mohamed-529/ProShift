import type { NextRequest } from "next/server";
import { z } from "zod";
import { parseJsonBody, withAuthRoute } from "@/backend/http";
import { UpdateCaseBomSchema } from "@/backend/schemas";
import {
  getCaseBomBlastRadius,
  updateCaseBom,
} from "@/backend/services/expansion-services";

const BomQuerySchema = z.object({
  planningHorizonHours: z.coerce.number().positive().max(2160).optional(),
});

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return withAuthRoute(req, "CASE_READ", async ({ db, session }) => {
    const raw: Record<string, string> = {};
    req.nextUrl.searchParams.forEach((v, k) => {
      if (v !== "") raw[k] = v;
    });
    const parsed = BomQuerySchema.parse(raw);
    const data = await getCaseBomBlastRadius(db, session, id, parsed.planningHorizonHours);
    return { data };
  });
}

export async function PUT(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return withAuthRoute(req, "CASE_WRITE", async ({ db, session }) => {
    const body = await parseJsonBody(req, UpdateCaseBomSchema);
    const data = await updateCaseBom(db, session, id, body);
    return { data };
  });
}
