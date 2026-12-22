import type { NextRequest } from "next/server";
import { withAuthRoute } from "@/backend/http";
import { computeCaseAnalysis } from "@/backend/services/decision-service";

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return withAuthRoute(req, "CASE_READ", async ({ db, session }) => {
    const elapsed = Number(req.nextUrl.searchParams.get("elapsedHours") ?? "0");
    const { analysisResult: res } = await computeCaseAnalysis(db, session, id, {
      elapsedHours: Number.isFinite(elapsed) && elapsed >= 0 ? elapsed : 0,
    });
    return { data: { impacts: res.impacts } };
  });
}
