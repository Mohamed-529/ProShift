import type { NextRequest } from "next/server";
import { buildSessionCookieHeader, loginWithPassword } from "@/backend/auth";
import { getConfig } from "@/backend/config";
import { getDb } from "@/backend/db";
import { parseJsonBody, withPublicRoute } from "@/backend/http";
import { LoginSchema } from "@/backend/schemas";

export async function POST(req: NextRequest) {
  return withPublicRoute(req, async () => {
    const body = await parseJsonBody(req, LoginSchema);
    const db = await getDb();
    const session = await loginWithPassword(db, body.email, body.password);
    const cfg = getConfig();
    return {
      data: {
        userId: session.userId,
        orgId: session.orgId,
        email: session.email,
        name: session.name,
        role: session.role,
        expiresAtIso: session.expiresAt.toISOString(),
      },
      headers: {
        "Set-Cookie": buildSessionCookieHeader(session.sessionId, cfg.sessionTtlHours * 3600),
      },
    };
  });
}
