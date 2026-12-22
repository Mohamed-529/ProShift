import type { NextRequest } from "next/server";
import { withAuthRoute } from "@/backend/http";
import { computeCaseAnalysis } from "@/backend/services/decision-service";

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return withAuthRoute(req, "CASE_READ", async ({ db, session }) => {
    const ts = req.nextUrl.searchParams.get("currentTimestampIso") ?? undefined;
    const elRaw = req.nextUrl.searchParams.get("elapsedHours");
    const elapsed = elRaw !== null ? Number(elRaw) : undefined;
    const { analysisResult: res } = await computeCaseAnalysis(db, session, id, {
      ...(ts ? { currentTimestampIso: ts } : {}),
      ...(elapsed !== undefined && Number.isFinite(elapsed) && elapsed >= 0 ? { elapsedHours: elapsed } : {}),
    });
    return {
      data: {
        caseId: res.caseId,
        caseState: res.caseState,
        recommendedSupplierId: res.recommendedSupplierId,
        eligibility: res.eligibility,
      },
    };
  });
}
