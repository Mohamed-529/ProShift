import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { computeInventoryRunway, projectSupplierArrival } from "../src/domain/inventory.js";
import { calculateFinancialImpact } from "../src/domain/financial.js";
import { calculateDecisionDeadline } from "../src/domain/deadline.js";
import { validateProbabilities } from "../src/domain/voi.js";
import type { InventoryParams, SupplierProfile } from "../src/domain/types.js";

const T0 = "2026-12-21T00:00:00.000Z";

function makeInventory(available: number, daily: number, buffer: number): InventoryParams {
  return {
    componentId: "ECU-BRK-884",
    availableInventoryUnits: available,
    dailyConsumptionUnits: daily,
    operatingHoursPerDay: 24,
    requiredQuantityUnits: 1000,
    approvalDurationHours: 2,
    safetyBufferHours: buffer,
    incidentTimestampIso: T0,
    downtimeCostPerHour: 10000,
    revenueExposurePerUnit: 5000,
    currency: "INR",
    isSyntheticAssumption: true,
  };
}

const verifiedSup: SupplierProfile = {
  id: "SUP-B",
  name: "Fallback",
  currency: "INR",
  unitPrice: 500,
  deliveryHours: 48,
  confirmedCapacityUnits: 1000,
  qualityCertStatus: "VERIFIED",
  priceStatus: "CONFIRMED",
  evidenceStatus: "VERIFIED",
  missingEvidenceFields: [],
  evidenceIds: ["EV-1"],
};

describe("Property-Based Invariants (fast-check)", () => {
  it("runway and downtime remain non-negative across arbitrary valid quantities", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 1_000_000 }),
        fc.integer({ min: 1, max: 100_000 }),
        fc.integer({ min: 0, max: 500 }),
        (avail, daily, delivery) => {
          const inv = makeInventory(avail, daily, 4);
          const runway = computeInventoryRunway(inv);
          const proj = projectSupplierArrival({
            inventory: inv,
            deliveryHours: delivery,
            elapsedHours: 0,
            includeApprovalDelay: true,
          });
          expect(runway.coverageHours.gte(0)).toBe(true);
          expect(proj.downtimeHours.gte(0)).toBe(true);
          expect(proj.shortageUnits).toBeGreaterThanOrEqual(0);
          expect(proj.shortageUnits).toBeLessThanOrEqual(1000);
        }
      )
    );
  });

  it("financial totalActualLoss equals exact sum of component costs (never includes revenueExposure)", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 5000 }),
        fc.integer({ min: 0, max: 200 }),
        (unitPrice, delivery) => {
          const inv = makeInventory(2000, 1000, 4);
          const imp = calculateFinancialImpact({
            inventory: inv,
            supplier: { ...verifiedSup, unitPrice, deliveryHours: delivery },
            elapsedHours: 0,
            includeApprovalDelay: true,
          });
          const expected = imp.procurementCost
            .plus(imp.expeditingCost)
            .plus(imp.downtimeCost)
            .plus(imp.acquisitionCost)
            .plus(imp.incrementalWaitingCost);
          expect(imp.totalActualLoss.eq(expected)).toBe(true);
        }
      )
    );
  });

  it("decision deadline decreases monotonically as safety buffer increases", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 20 }),
        fc.integer({ min: 1, max: 20 }),
        (b1, delta) => {
          const inv1 = makeInventory(5000, 1000, b1);
          const inv2 = makeInventory(5000, 1000, b1 + delta);
          const d1 = calculateDecisionDeadline({ inventory: inv1, fallbackSupplier: verifiedSup, currentTimestampIso: T0 });
          const d2 = calculateDecisionDeadline({ inventory: inv2, fallbackSupplier: verifiedSup, currentTimestampIso: T0 });
          expect(d1.remainingDecisionHours?.gt(d2.remainingDecisionHours ?? 0)).toBe(true);
        }
      )
    );
  });

  it("valid probability pairs summing to 1 always pass validation", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 1000 }), (pInt) => {
        const p = pInt / 1000;
        const q = (1000 - pInt) / 1000;
        expect(() => {
          validateProbabilities([p, q]);
        }).not.toThrow();
      })
    );
  });
});
