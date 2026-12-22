import { describe, expect, it } from "vitest";
import { calculateFinancialImpact } from "../src/domain/financial.js";
import { formatMoney } from "../src/domain/money.js";
import {
  recordHumanApproval,
  transitionCase,
  type RecoveryCaseState,
} from "../src/domain/state-machine.js";
import type { Actor, EvidenceRecord, InventoryParams, SupplierProfile } from "../src/domain/types.js";

const T0 = "2026-12-21T00:00:00.000Z";
const T2 = "2026-12-21T02:00:00.000Z";

const inventory: InventoryParams = {
  componentId: "ECU-BRK-884",
  availableInventoryUnits: 5000,
  dailyConsumptionUnits: 1000,
  operatingHoursPerDay: 24,
  requiredQuantityUnits: 5000,
  approvalDurationHours: 2,
  safetyBufferHours: 4,
  incidentTimestampIso: T0,
  downtimeCostPerHour: 50000,
  revenueExposurePerUnit: 15000,
  currency: "INR",
  isSyntheticAssumption: true,
};

const supB: SupplierProfile = {
  id: "SUP-B",
  name: "Bharat Precision Systems",
  currency: "INR",
  unitPrice: 650,
  deliveryHours: 96,
  confirmedCapacityUnits: 5000,
  qualityCertStatus: "VERIFIED",
  priceStatus: "CONFIRMED",
  evidenceStatus: "VERIFIED",
  missingEvidenceFields: [],
  evidenceIds: ["EV-B-DEL"],
};

const manager: Actor = { id: "M1", name: "Mgr", role: "PROCUREMENT_MANAGER", authenticated: true };

const trustedDelivery: EvidenceRecord = {
  id: "EV-B-DEL",
  caseId: "CASE-3A",
  supplierId: "SUP-B",
  componentId: "ECU-BRK-884",
  field: "deliveryHours",
  value: 96,
  unit: "hours",
  status: "VERIFIED",
  sourceDocumentId: "DOC-B-01",
  sourceExcerpt: "4 days",
  observedAtIso: T0,
  version: 1,
  contentHash: "h-b-96",
  isSyntheticAssumption: true,
};

describe("Phase 3A — Financial Snapshot, Authoritative Evidence & Execution Revalidation", () => {
  it("3A.1 rejects individual manipulation of EVERY financial snapshot field (including revenueExposure, expeditingCost, operationalLoss, arrivalHours, downtimeHours)", () => {
    const base: RecoveryCaseState = {
      caseId: "CASE-3A",
      state: "AWAITING_APPROVAL",
      version: 1,
      policyVersion: "1.0.0",
      approvalSnapshots: [],
      auditLog: [],
      processedIdempotencyKeys: [],
    };
    const imp = calculateFinancialImpact({
      inventory,
      supplier: supB,
      elapsedHours: 0,
      includeApprovalDelay: true,
    });
    const validFin = {
      currency: "INR",
      procurementCost: formatMoney(imp.procurementCost),
      expeditingCost: formatMoney(imp.expeditingCost),
      operationalLoss: formatMoney(imp.downtimeCost),
      totalActualLoss: formatMoney(imp.totalActualLoss),
      revenueExposure: formatMoney(imp.revenueExposure),
      arrivalHours: imp.arrivalHours.toString(),
      downtimeHours: imp.downtimeHours.toString(),
      shortageUnits: imp.shortageUnits,
    };

    const tamperedVariants: Array<[string, Record<string, unknown>]> = [
      ["currency", { ...validFin, currency: "USD" }],
      ["procurementCost", { ...validFin, procurementCost: "999.00" }],
      ["expeditingCost", { ...validFin, expeditingCost: "500.00" }],
      ["operationalLoss", { ...validFin, operationalLoss: "123.00" }],
      ["totalActualLoss", { ...validFin, totalActualLoss: "100.00" }],
      ["revenueExposure", { ...validFin, revenueExposure: "99999999.00" }],
      ["arrivalHours", { ...validFin, arrivalHours: "1" }],
      ["downtimeHours", { ...validFin, downtimeHours: "99" }],
      ["shortageUnits", { ...validFin, shortageUnits: 42 }],
    ];

    for (const [field, badFin] of tamperedVariants) {
      expect(() => {
        recordHumanApproval({
          current: base,
          actor: manager,
          expectedVersion: 1,
          timestampIso: T0,
          reason: `Tamper ${field}`,
          supplier: supB,
          inventory,
          currentEvidenceVersions: { "EV-B-DEL": 1 },
          trustedEvidenceRecords: [trustedDelivery],
          snapshot: {
            approvedSupplierId: "SUP-B",
            referencedEvidence: [
              { id: "EV-B-DEL", supplierId: "SUP-B", field: "deliveryHours", value: 96, version: 1, status: "VERIFIED" },
            ],
            financialSnapshot: badFin as typeof validFin,
          },
        });
      }, `Expected ${field} manipulation to be rejected`).toThrow(/financial snapshot/i);
    }
  });

  it("3A.2 requires authoritative trustedEvidenceRecords and rejects 96->999 delivery manipulation or expired evidence", () => {
    const base: RecoveryCaseState = {
      caseId: "CASE-3A",
      state: "AWAITING_APPROVAL",
      version: 1,
      policyVersion: "1.0.0",
      approvalSnapshots: [],
      auditLog: [],
      processedIdempotencyKeys: [],
    };
    const imp = calculateFinancialImpact({ inventory, supplier: supB, elapsedHours: 0, includeApprovalDelay: true });
    const validFin = {
      currency: "INR",
      procurementCost: formatMoney(imp.procurementCost),
      expeditingCost: "0.00",
      operationalLoss: "0.00",
      totalActualLoss: formatMoney(imp.totalActualLoss),
      revenueExposure: "0.00",
      arrivalHours: imp.arrivalHours.toString(),
      downtimeHours: "0",
      shortageUnits: 0,
    };

    // Changing delivery evidence value from 96 -> 999 without trusted record must fail
    expect(() => {
      recordHumanApproval({
        current: base,
        actor: manager,
        expectedVersion: 1,
        timestampIso: T0,
        reason: "Omitted trusted records + 999h",
        supplier: supB,
        inventory,
        currentEvidenceVersions: { "EV-B-DEL": 1 },
        trustedEvidenceRecords: [],
        snapshot: {
          approvedSupplierId: "SUP-B",
          referencedEvidence: [
            { id: "EV-B-DEL", supplierId: "SUP-B", field: "deliveryHours", value: 999, version: 1, status: "VERIFIED" },
          ],
          financialSnapshot: validFin,
        },
      });
    }).toThrow(/trusted|authoritative/i);

    // Expired evidence rejected
    expect(() => {
      recordHumanApproval({
        current: base,
        actor: manager,
        expectedVersion: 1,
        timestampIso: T2,
        reason: "Expired evidence",
        supplier: supB,
        inventory,
        currentEvidenceVersions: { "EV-B-DEL": 1 },
        trustedEvidenceRecords: [{ ...trustedDelivery, expiresAtIso: T0 }],
        snapshot: {
          approvedSupplierId: "SUP-B",
          referencedEvidence: [
            { id: "EV-B-DEL", supplierId: "SUP-B", field: "deliveryHours", value: 96, version: 1, status: "VERIFIED" },
          ],
          financialSnapshot: validFin,
        },
      });
    }).toThrow(/expired/i);
  });

  it("3A.3 requires currentEvidenceVersions + full revalidation before EXECUTED", () => {
    const imp = calculateFinancialImpact({ inventory, supplier: supB, elapsedHours: 0, includeApprovalDelay: true });
    const base: RecoveryCaseState = {
      caseId: "CASE-3A",
      state: "AWAITING_APPROVAL",
      version: 1,
      policyVersion: "1.0.0",
      approvalSnapshots: [],
      auditLog: [],
      processedIdempotencyKeys: [],
    };
    const approved = recordHumanApproval({
      current: base,
      actor: manager,
      expectedVersion: 1,
      timestampIso: T0,
      reason: "Approve",
      supplier: supB,
      inventory,
      currentEvidenceVersions: { "EV-B-DEL": 1 },
      trustedEvidenceRecords: [trustedDelivery],
      snapshot: {
        approvedSupplierId: "SUP-B",
        referencedEvidence: [
          { id: "EV-B-DEL", supplierId: "SUP-B", field: "deliveryHours", value: 96, version: 1, status: "VERIFIED" },
        ],
        financialSnapshot: {
          currency: "INR",
          procurementCost: formatMoney(imp.procurementCost),
          expeditingCost: "0.00",
          operationalLoss: "0.00",
          totalActualLoss: formatMoney(imp.totalActualLoss),
          revenueExposure: "0.00",
          arrivalHours: imp.arrivalHours.toString(),
          downtimeHours: "0",
          shortageUnits: 0,
        },
      },
    });

    // Attempting EXECUTED without currentEvidenceVersions must be rejected
    expect(() => {
      transitionCase({
        current: approved,
        toState: "EXECUTED",
        actor: manager,
        expectedVersion: approved.version,
        timestampIso: T2,
        reason: "Missing versions at execute",
      });
    }).toThrow(/currentEvidenceVersions/i);

    // Attempting EXECUTED with ineligible supplier must be rejected
    expect(() => {
      transitionCase({
        current: approved,
        toState: "EXECUTED",
        actor: manager,
        expectedVersion: approved.version,
        timestampIso: T2,
        reason: "Ineligible at execute",
        currentEvidenceVersions: { "EV-B-DEL": 1 },
        supplier: { ...supB, qualityCertStatus: "EXPIRED" },
        inventory,
      });
    }).toThrow(/INELIGIBLE_SUPPLIER_EXECUTION|status "BLOCKED"/i);

    // Valid execution with eligible supplier + matching versions succeeds
    const executed = transitionCase({
      current: approved,
      toState: "EXECUTED",
      actor: manager,
      expectedVersion: approved.version,
      timestampIso: T2,
      reason: "Valid execute",
      currentEvidenceVersions: { "EV-B-DEL": 1 },
      supplier: supB,
      inventory,
    });
    expect(executed.state).toBe("EXECUTED");
  });
});
