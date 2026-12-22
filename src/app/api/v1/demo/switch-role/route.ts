import type { NextRequest } from "next/server";
import { z } from "zod";
import {
  buildSessionCookieHeader,
  issueDemoSession,
  revokeSession,
} from "@/backend/auth";
import { getConfig } from "@/backend/config";
import { ApiError, createRequestId, handleApiError, okResponse } from "@/backend/errors";
import { parseJsonBody } from "@/backend/http";
import { assertCsrfOrigin, requireSession } from "@/backend/auth";
import { getDb } from "@/backend/db";
import { assertDemoEnabled } from "@/backend/services/case-service";

const SwitchRoleSchema = z
  .object({
    role: z.enum(["ANALYST", "PROCUREMENT_MANAGER", "QUALITY_LEAD", "AUDITOR"]),
  })
  .strict();

export async function POST(req: NextRequest) {
  const requestId = createRequestId();
  try {
    assertCsrfOrigin(req);
    const cfg = getConfig();
    assertDemoEnabled(cfg.demoEnabled);
    const db = await getDb();
    const current = await requireSession(req, db);
    if (!current.orgId.startsWith("ORG-DEMO-")) {
      throw new ApiError(
        403,
        "DEMO_ROLE_SWITCH_FORBIDDEN",
        "Role handoff is restricted to isolated synthetic demo workspaces."
      );
    }
    const body = await parseJsonBody(req, SwitchRoleSchema);
    const nextSession = await issueDemoSession(db, current.orgId, body.role);
    await revokeSession(db, current.sessionId);

    const cookieHeader = buildSessionCookieHeader(
      nextSession.sessionId,
      cfg.sessionTtlHours * 3600
    );
    return okResponse(
      {
        userId: nextSession.userId,
        orgId: nextSession.orgId,
        role: nextSession.role,
        email: nextSession.email,
        name: nextSession.name,
        simulationMode: true,
      },
      requestId,
      200,
      { "Set-Cookie": cookieHeader }
    );
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
