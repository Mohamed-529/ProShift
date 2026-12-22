import type { NextRequest } from "next/server";
import {
  clearSessionCookieHeader,
  requireSession,
  revokeSession,
} from "@/backend/auth";
import { getDb } from "@/backend/db";
import { withPublicRoute } from "@/backend/http";

export async function POST(req: NextRequest) {
  return withPublicRoute(req, async () => {
    const db = await getDb();
    const session = await requireSession(req, db);
    await revokeSession(db, session.sessionId);
    return {
      data: { loggedOut: true },
      headers: { "Set-Cookie": clearSessionCookieHeader() },
    };
  });
}
