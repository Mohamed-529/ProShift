import { randomUUID } from "node:crypto";
import type { Db } from "mongodb";
import type { NextRequest } from "next/server";
import { z } from "zod";
import {
  buildSessionCookieHeader,
  issueDemoSession,
  requireSession,
  type AuthenticatedSession,
} from "@/backend/auth";
import { getConfig } from "@/backend/config";
import { getDb } from "@/backend/db";
import { parseJsonBody, withPublicRoute } from "@/backend/http";
import { MongoRepository } from "@/backend/repositories";
import {
  assertDemoEnabled,
  seedSyntheticDemoWorkspace,
} from "@/backend/services/case-service";
import { computeCaseAnalysis } from "@/backend/services/decision-service";

async function buildInitialWorkspace(db: Db, session: AuthenticatedSession, caseId: string) {
  const repo = new MongoRepository(db);
  const [caseDoc, suppliers, evidence, sourceDocuments, snapshots, auditEvents, computed] =
    await Promise.all([
      repo.getCase(session.orgId, caseId),
      repo.listSuppliers(session.orgId, caseId),
      repo.listEvidence(session.orgId, caseId),
      repo.listSourceDocuments(session.orgId, caseId),
      repo.listSnapshots(session.orgId, caseId),
      repo.listAuditEvents(session.orgId, caseId),
      computeCaseAnalysis(db, session, caseId),
    ]);

  return {
    caseDoc,
    suppliers,
    evidence,
    sourceDocuments,
    analysis: computed.analysisResult,
    snapshots,
    auditEvents,
    readyStatus: { mongoConnected: true, geminiConfigured: Boolean(getConfig().geminiApiKey) },
    initialRescuePlan: null,
    initialRescuePlanElapsedHours: 0,
    initialRecoveryPacks: [],
  };
}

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
        const initialWorkspace = await buildInitialWorkspace(db, existingSession, "CASE-ECU-BRK-884").catch(() => undefined);
        return {
          data: {
            userId: existingSession.userId,
            orgId: existingSession.orgId,
            caseId: "CASE-ECU-BRK-884",
            role: existingSession.role,
            email: existingSession.email,
            name: existingSession.name,
            simulationMode: true,
            ...(initialWorkspace ? { initialWorkspace } : {}),
          },
        };
      }
      if (existingSession.orgId.startsWith("ORG-DEMO-") && body.resetExisting) {
        orgId = existingSession.orgId;
      }
    } catch {
      // New isolated guided demo session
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
    const initialWorkspace = await buildInitialWorkspace(
      db,
      {
        sessionId: session.sessionId,
        userId: session.userId,
        orgId: seeded.orgId,
        role: session.role,
        email: session.email,
        name: session.name,
        expiresAt: session.expiresAt,
      },
      seeded.caseId
    ).catch(() => undefined);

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
        ...(initialWorkspace ? { initialWorkspace } : {}),
      },
      status: 201,
      headers: { "Set-Cookie": cookieHeader },
    };
  });
}
