import type { Db } from "mongodb";
import {
  evaluateDecisionFragility,
  type FragilityEvaluationResult,
  type FragilityPerturbations,
} from "../../domain/fragility.js";
import { assertPermission, type AuthenticatedSession } from "../auth.js";
import { MongoRepository } from "../repositories.js";

/**
 * Pure read-only fragility stress simulation against authoritative server case records.
 * Never mutates cases, suppliers, evidence, approvals, recommendations, packs, or audit logs.
 */
export async function simulateCaseFragility(
  db: Db,
  session: AuthenticatedSession,
  params: {
    caseId: string;
    supplierId?: string | undefined;
    elapsedHours?: number | undefined;
    perturbations: FragilityPerturbations;
  }
): Promise<FragilityEvaluationResult> {
  assertPermission(session, "CASE_READ");

  const repo = new MongoRepository(db);
  const c = await repo.getCase(session.orgId, params.caseId);
  const suppliers = await repo.listSuppliers(session.orgId, params.caseId);
  const evidence = await repo.listEvidence(session.orgId, params.caseId);

  const selectedSupplier =
    (params.supplierId ? suppliers.find((s) => s.id === params.supplierId) : undefined) ??
    suppliers.find((s) => s.id === "SUP-B") ??
    suppliers[0];

  if (!selectedSupplier) {
    return evaluateDecisionFragility(
      {
        availableInventoryUnits: Number(c.inventory.availableInventoryUnits),
        dailyConsumptionUnits: Number(c.inventory.dailyConsumptionUnits),
        orderQuantityUnits: Number(c.inventory.requiredQuantityUnits),
        originalLeadTimeHours: 96,
        revisedSupplierLeadTimeHours: 168,
        elapsedHours: params.elapsedHours ?? 2,
        approvalDurationHours: Number(c.inventory.approvalDurationHours),
        safetyBufferHours: Number(c.inventory.safetyBufferHours),
        emergencyArrivalHours: 100,
        confirmedEmergencyCapacityUnits: null,
        unitPriceInr: 650,
        expeditePremiumPerUnitInr: 100,
        fixedExpediteCostInr: 0,
        downtimeCostPerHourInr: Number(c.inventory.downtimeCostPerHour),
        qualityCertValid: false,
        hasPendingContradiction: false,
      },
      params.perturbations
    );
  }

  const supEv = evidence.filter((e) => e.supplierId === selectedSupplier.id);
  const hasPendingContradiction = supEv.some((e) => e.status === "CONFLICT");
  const qualityCertValid =
    selectedSupplier.qualityCertStatus === "VERIFIED" &&
    !supEv.some((e) => e.field === "qualityCert" && e.status === "EXPIRED");

  return evaluateDecisionFragility(
    {
      availableInventoryUnits: Number(c.inventory.availableInventoryUnits),
      dailyConsumptionUnits: Number(c.inventory.dailyConsumptionUnits),
      orderQuantityUnits: Number(c.inventory.requiredQuantityUnits),
      originalLeadTimeHours: 96,
      revisedSupplierLeadTimeHours: Number(selectedSupplier.deliveryHours),
      elapsedHours: params.elapsedHours ?? 2,
      approvalDurationHours: Number(c.inventory.approvalDurationHours),
      safetyBufferHours: Number(c.inventory.safetyBufferHours),
      emergencyArrivalHours: 100,
      confirmedEmergencyCapacityUnits:
        selectedSupplier.confirmedCapacityUnits !== null
          ? Number(selectedSupplier.confirmedCapacityUnits)
          : null,
      unitPriceInr: Number(selectedSupplier.unitPrice),
      expeditePremiumPerUnitInr: 100,
      fixedExpediteCostInr: 0,
      downtimeCostPerHourInr: Number(c.inventory.downtimeCostPerHour),
      qualityCertValid,
      hasPendingContradiction,
    },
    params.perturbations
  );
}
