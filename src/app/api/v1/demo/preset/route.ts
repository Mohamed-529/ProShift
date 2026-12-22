import type { NextRequest } from "next/server";
import { z } from "zod";
import { ApiError } from "@/backend/errors";
import { parseJsonBody, withAuthRoute } from "@/backend/http";
import { getConfig } from "@/backend/config";
import { assertDemoEnabled, seedSyntheticDemoWorkspace } from "@/backend/services/case-service";
import { MongoRepository } from "@/backend/repositories";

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
      return { data: { preset, caseId: res.caseId, incidentTimestampIso: res.incidentTimestampIso } };
    }

    const repo = new MongoRepository(db);
    await seedSyntheticDemoWorkspace(db, {
      orgId: session.orgId,
      resetExisting: true,
      incidentTimestampIso: now,
    });

    if (preset === "B_EV_BATTERY") {
      await db.collection("recovery_cases").updateOne(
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
      );
      await repo.upsertSupplier({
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
      });
      return { data: { preset, caseId: "CASE-ECU-BRK-884", incidentTimestampIso: now } };
    }

    // Preset C: Zero-Buffer Stockout
    await db.collection("recovery_cases").updateOne(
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
    );
    await repo.upsertSupplier({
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
    });
    return { data: { preset, caseId: "CASE-ECU-BRK-884", incidentTimestampIso: now } };
  });
}
