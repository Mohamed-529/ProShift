import type { NextRequest } from "next/server";
import { getConfig } from "@/backend/config";
import { getDb } from "@/backend/db";
import { withPublicRoute } from "@/backend/http";

export async function GET(req: NextRequest) {
  return withPublicRoute(req, async () => {
    const cfg = getConfig();
    const db = await getDb();
    await db.command({ ping: 1 });
    return {
      data: {
        status: "ready",
        database: "connected",
        geminiConfigured: Boolean(cfg.geminiApiKey),
      },
    };
  });
}
