import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { z } from "zod";
import {
  buildSessionCookieHeader,
  issueDemoSession,
  requireSession,
} from "@/backend/auth";
import { getConfig } from "@/backend/config";
import { getDb } from "@/backend/db";
import { parseJsonBody, withPublicRoute } from "@/backend/http";
import {
  assertDemoEnabled,
  seedSyntheticDemoWorkspace,
} from "@/backend/services/case-service";

const DemoStartSchema = z
  .object({
    persona: z
      .enum(["ANALYST", "PROCUREMENT_MANAGER", "QUALITY_LEAD", "AUDITOR"])
      .default("ANALYST"),
    resetExisting: z.boolean().default(false),
  })
  .strict();

export async function POST(req: NextRequest) {
  return withPublicRoute(req, async () => {
    const cfg = getConfig();
    assertDemoEnabled(cfg.demoEnabled);
    let body: z.infer<typeof DemoStartSchema> = { persona: "ANALYST", resetExisting: false };
    try {
      body = await parseJsonBody(req, DemoStartSchema);
    } catch {
      // Allow empty body with defaults
    }

    const db = await getDb();
    let orgId = `ORG-DEMO-${randomUUID().slice(0, 8).toUpperCase()}`;
    try {
      const existingSession = await requireSession(req, db);
      if (existingSession.orgId.startsWith("ORG-DEMO-") && !body.resetExisting) {
        return {
          data: {
            userId: existingSession.userId,
            orgId: existingSession.orgId,
            caseId: "CASE-ECU-BRK-884",
            role: existingSession.role,
            email: existingSession.email,
            name: existingSession.name,
            simulationMode: true,
          },
        };
      }
      if (existingSession.orgId.startsWith("ORG-DEMO-") && body.resetExisting) {
        orgId = existingSession.orgId;
      }
    } catch {
      // New isolated judge session
    }

    const incidentTimestampIso = new Date().toISOString();
    const seeded = await seedSyntheticDemoWorkspace(db, {
      orgId,
      resetExisting: body.resetExisting,
      incidentTimestampIso,
    });
    const session = await issueDemoSession(db, orgId, body.persona);
    const cookieHeader = buildSessionCookieHeader(
      session.sessionId,
      cfg.sessionTtlHours * 3600
    );

    return {
      data: {
        userId: session.userId,
        orgId: seeded.orgId,
        caseId: seeded.caseId,
        role: session.role,
        email: session.email,
        name: session.name,
        simulationClockIso: seeded.incidentTimestampIso,
        simulationMode: true,
      },
      status: 201,
      headers: { "Set-Cookie": cookieHeader },
    };
  });
}
