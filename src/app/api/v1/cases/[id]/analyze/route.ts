import type { NextRequest } from "next/server";
import { parseJsonBody, withAuthRoute } from "@/backend/http";
import { AnalyzeCaseSchema } from "@/backend/schemas";
import { analyzeCase } from "@/backend/services/decision-service";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return withAuthRoute(req, "ANALYZE_RUN", async ({ db, session }) => {
    let opts: { currentTimestampIso?: string | undefined; elapsedHours?: number | undefined } = {};
    try {
      opts = await parseJsonBody(req, AnalyzeCaseSchema);
    } catch {
      // Allow empty POST body with defaults
    }
    const res = await analyzeCase(db, session, id, {
      ...(opts.currentTimestampIso !== undefined ? { currentTimestampIso: opts.currentTimestampIso } : {}),
      ...(opts.elapsedHours !== undefined ? { elapsedHours: opts.elapsedHours } : {}),
    });
    return { data: res };
  });
}
