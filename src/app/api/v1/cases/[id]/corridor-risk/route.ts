import type { NextRequest } from "next/server";
import { z } from "zod";
import { withAuthRoute } from "@/backend/http";
import { evaluateCaseCorridors } from "@/backend/services/corridor-service";

const CorridorQuerySchema = z.object({
  simulateStormShock: z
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
    const parsed = CorridorQuerySchema.parse(raw);
    const data = await evaluateCaseCorridors(db, session, id, parsed);
    return { data };
  });
}
