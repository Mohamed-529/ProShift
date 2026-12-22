import type { NextRequest } from "next/server";
import { withPublicRoute } from "@/backend/http";

export async function GET(req: NextRequest) {
  return withPublicRoute(req, () =>
    Promise.resolve({
      data: {
        service: "proofshift-api",
        status: "healthy",
        timestampIso: new Date().toISOString(),
      },
    })
  );
}
