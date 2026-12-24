import type { Db } from "mongodb";
import type { NextRequest } from "next/server";
import { z } from "zod";
import type { AuthenticatedSession } from "@/backend/auth";
import { ApiError } from "@/backend/errors";
import { parseJsonBody, withAuthRoute } from "@/backend/http";
import { getConfig } from "@/backend/config";
import { assertDemoEnabled, seedSyntheticDemoWorkspace } from "@/backend/services/case-service";
import { computeCaseAnalysis } from "@/backend/services/decision-service";
import { MongoRepository } from "@/backend/repositories";

async function buildPresetWorkspace(db: Db, session: AuthenticatedSession, caseId: string) {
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

const PresetSchema = z
  .object({
    preset: z.enum(["A_CHENNAI_ECU", "B_EV_BATTERY", "C_ZERO_BUFFER"]),
  })
  .strict();

export async function POST(req: NextRequest) {
  return withAuthRoute(req, null, async ({ db, session }) => {
    const cfg = getConfig();
    assertDemoEnabled(cfg.demoEnabled);
    if (session.role !== "ADMIN" && !session.orgId.startsWith("ORG-DEMO-")) {
      throw new ApiError(403, "FORBIDDEN", "Scenario presets are restricted to isolated demo workspaces.");
    }
    const { preset } = await parseJsonBody(req, PresetSchema);
    const now = new Date().toISOString();

    if (preset === "A_CHENNAI_ECU") {
      const res = await seedSyntheticDemoWorkspace(db, {
        orgId: session.orgId,
        resetExisting: true,
        incidentTimestampIso: now,
      });
      const initialWorkspace = await buildPresetWorkspace(db, session, res.caseId).catch(() => undefined);
      return {
        data: {
          preset,
          caseId: res.caseId,
          incidentTimestampIso: res.incidentTimestampIso,
          ...(initialWorkspace ? { initialWorkspace } : {}),
        },
      };
    }

    const repo = new MongoRepository(db);
    await seedSyntheticDemoWorkspace(db, {
      orgId: session.orgId,
      resetExisting: true,
      incidentTimestampIso: now,
    });

    if (preset === "B_EV_BATTERY") {
      await Promise.all([
        db.collection("recovery_cases").updateOne(
          { orgId: session.orgId, caseId: "CASE-ECU-BRK-884" },
          {
            $set: {
              title: "EV Battery Pack — Capacity Crunch Preset B (SYNTHETIC)",
              state: "INVESTIGATING",
              version: 1,
              inventory: {
                componentId: "CELL-LFP-480",
                availableInventoryUnits: 2400,
                dailyConsumptionUnits: 1200,
                operatingHoursPerDay: 24,
                requiredQuantityUnits: 4000,
                approvalDurationHours: 2,
                safetyBufferHours: 4,
                incidentTimestampIso: now,
                downtimeCostPerHour: 75000,
                revenueExposurePerUnit: 22000,
                currency: "INR",
                isSyntheticAssumption: true,
              },
              updatedAtIso: now,
            },
          }
        ),
        repo.upsertSupplier({
          orgId: session.orgId,
          caseId: "CASE-ECU-BRK-884",
          id: "SUP-B",
          name: "Deccan Cell Systems",
          currency: "INR",
          unitPrice: 920,
          deliveryHours: 94,
          confirmedCapacityUnits: 1800,
          qualityCertStatus: "VERIFIED",
          priceStatus: "CONFIRMED",
          evidenceStatus: "VERIFIED",
          missingEvidenceFields: [],
          evidenceIds: ["EV-B-DEL", "EV-B-PRICE", "EV-B-CAP", "EV-B-CERT"],
          updatedAtIso: now,
        }),
      ]);
      const initialWorkspace = await buildPresetWorkspace(db, session, "CASE-ECU-BRK-884").catch(() => undefined);
      return {
        data: {
          preset,
          caseId: "CASE-ECU-BRK-884",
          incidentTimestampIso: now,
          ...(initialWorkspace ? { initialWorkspace } : {}),
        },
      };
    }

    // Preset C: Zero-Buffer Stockout
    await Promise.all([
      db.collection("recovery_cases").updateOne(
        { orgId: session.orgId, caseId: "CASE-ECU-BRK-884" },
        {
          $set: {
            title: "Zero-Buffer Stockout — Immediate Escalation Preset C (SYNTHETIC)",
            state: "INVESTIGATING",
            version: 1,
            inventory: {
              componentId: "SNS-ABS-102",
              availableInventoryUnits: 600,
              dailyConsumptionUnits: 1200,
              operatingHoursPerDay: 24,
              requiredQuantityUnits: 3000,
              approvalDurationHours: 2,
              safetyBufferHours: 4,
              incidentTimestampIso: now,
              downtimeCostPerHour: 60000,
              revenueExposurePerUnit: 18000,
              currency: "INR",
              isSyntheticAssumption: true,
            },
            updatedAtIso: now,
          },
        }
      ),
      repo.upsertSupplier({
        orgId: session.orgId,
        caseId: "CASE-ECU-BRK-884",
        id: "SUP-B",
        name: "Bharat Precision Systems",
        currency: "INR",
        unitPrice: 650,
        deliveryHours: 24,
        confirmedCapacityUnits: 3000,
        qualityCertStatus: "VERIFIED",
        priceStatus: "CONFIRMED",
        evidenceStatus: "VERIFIED",
        missingEvidenceFields: [],
        evidenceIds: ["EV-B-DEL", "EV-B-PRICE", "EV-B-CAP", "EV-B-CERT"],
        updatedAtIso: now,
      }),
    ]);
    const initialWorkspace = await buildPresetWorkspace(db, session, "CASE-ECU-BRK-884").catch(() => undefined);
    return {
      data: {
        preset,
        caseId: "CASE-ECU-BRK-884",
        incidentTimestampIso: now,
        ...(initialWorkspace ? { initialWorkspace } : {}),
      },
    };
  });
}
