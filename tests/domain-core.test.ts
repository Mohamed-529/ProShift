import { describe, expect, it } from "vitest";
import { assertSameCurrency, d, formatMoney, nonNegative, positive, roundMoney } from "../src/domain/money.js";
import { computeInventoryRunway, projectSupplierArrival } from "../src/domain/inventory.js";
import { evaluateAllSuppliers, evaluateSupplierEligibility } from "../src/domain/eligibility.js";
import { calculateAvoidedCost, calculateFinancialImpact } from "../src/domain/financial.js";
import { evaluateValueOfInformation, validateProbabilities } from "../src/domain/voi.js";
import { calculateDecisionDeadline } from "../src/domain/deadline.js";
import { generateTargetedEvidenceRequest } from "../src/domain/evidence-request.js";
import { EvidenceDependencyGraph } from "../src/domain/dependency-graph.js";
import type { InventoryParams, SupplierProfile } from "../src/domain/types.js";

const T0 = "2026-12-21T00:00:00.000Z";

const baseInventory: InventoryParams = {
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

const supA: SupplierProfile = {
  id: "SUP-A",
  name: "Apex Precision",
  currency: "INR",
  unitPrice: 500,
  deliveryHours: 72,
  confirmedCapacityUnits: 5000,
  qualityCertStatus: "MISSING",
  priceStatus: "CONFIRMED",
  evidenceStatus: "UNVERIFIED",
  missingEvidenceFields: ["qualityCert"],
  evidenceIds: ["EV-A-1"],
};

const supB: SupplierProfile = {
  id: "SUP-B",
  name: "Bharat Motors Supply",
  currency: "INR",
  unitPrice: 650,
  deliveryHours: 96,
  confirmedCapacityUnits: 5000,
  qualityCertStatus: "VERIFIED",
  priceStatus: "CONFIRMED",
  evidenceStatus: "VERIFIED",
  missingEvidenceFields: [],
  evidenceIds: ["EV-B-1"],
};

const supC: SupplierProfile = {
  id: "SUP-C",
  name: "Coromandel Components",
  currency: "INR",
  unitPrice: 450,
  deliveryHours: 48,
  confirmedCapacityUnits: null,
  qualityCertStatus: "VERIFIED",
  priceStatus: "CONFIRMED",
  evidenceStatus: "UNVERIFIED",
  missingEvidenceFields: ["capacityUnits"],
  evidenceIds: ["EV-C-1"],
};

describe("Phase 2.1 — Money & Inventory Runway", () => {
  it("avoids IEEE-754 floating point drift on decimal currency", () => {
    expect(roundMoney(d("0.1").plus("0.2")).toFixed(2)).toBe("0.30");
    expect(formatMoney("1234.565")).toBe("1234.57");
    expect(() => {
      d("NaN");
    }).toThrow();
    expect(() => {
      nonNegative(-1, "x");
    }).toThrow();
    expect(() => {
      positive(0, "x");
    }).toThrow();
    expect(() => {
      assertSameCurrency("INR", "USD", "test");
    }).toThrow();
  });

  it("computes exact 120h runway for Chennai ECU-BRK-884", () => {
    const r = computeInventoryRunway(baseInventory);
    expect(r.coverageHours.toString()).toBe("120");
    expect(r.stockoutTimestampIso).toBe("2026-12-26T00:00:00.000Z");
  });

  it("handles zero inventory and rejects zero consumption", () => {
    const r = computeInventoryRunway({ ...baseInventory, availableInventoryUnits: 0 });
    expect(r.coverageHours.toString()).toBe("0");
    expect(() =>
      computeInventoryRunway({ ...baseInventory, dailyConsumptionUnits: 0 })
    ).toThrow();
  });

  it("projects arrival, delay, downtime and whole-unit shortage accurately", () => {
    const p = projectSupplierArrival({
      inventory: baseInventory,
      deliveryHours: 168,
      elapsedHours: 2,
      includeApprovalDelay: false,
    });
    expect(p.arrivalHours.toString()).toBe("170");
    expect(p.downtimeHours.toString()).toBe("50");
    expect(p.shortageUnits).toBe(2083);
  });
});

describe("Phase 2.2 — Supplier Eligibility & Policy", () => {
  it("classifies SUP-A CONDITIONAL, SUP-B ELIGIBLE, SUP-C CONDITIONAL", () => {
    expect(evaluateSupplierEligibility(supA, 5000, "INR").status).toBe("CONDITIONAL");
    expect(evaluateSupplierEligibility(supB, 5000, "INR").status).toBe("ELIGIBLE");
    expect(evaluateSupplierEligibility(supC, 5000, "INR").status).toBe("CONDITIONAL");
  });

  it("blocks conflicted, expired, ambiguous-price, or under-capacity suppliers", () => {
    expect(
      evaluateSupplierEligibility({ ...supB, evidenceStatus: "CONFLICT" }, 5000, "INR").status
    ).toBe("BLOCKED");
    expect(
      evaluateSupplierEligibility({ ...supB, qualityCertStatus: "EXPIRED" }, 5000, "INR").status
    ).toBe("BLOCKED");
    expect(
      evaluateSupplierEligibility({ ...supB, priceStatus: "AMBIGUOUS" }, 5000, "INR").status
    ).toBe("BLOCKED");
    expect(
      evaluateSupplierEligibility({ ...supB, confirmedCapacityUnits: 1000 }, 5000, "INR").status
    ).toBe("BLOCKED");
    expect(
      evaluateSupplierEligibility({ ...supB, freshnessExpired: true }, 5000, "INR").status
    ).toBe("BLOCKED");
    expect(
      evaluateSupplierEligibility({ ...supB, qualityCertStatus: "CONFLICT" }, 5000, "INR").status
    ).toBe("BLOCKED");
    expect(
      evaluateSupplierEligibility({ ...supB, priceStatus: "INDICATIVE" }, 5000, "INR").status
    ).toBe("CONDITIONAL");
  });

  it("returns ESCALATION_REQUIRED when no eligible fallback exists", () => {
    const res = evaluateAllSuppliers([supA, supC], 5000, "INR");
    expect(res.hasEligibleFallback).toBe(false);
    expect(res.overallStatus).toBe("ESCALATION_REQUIRED");
  });

  it("rejects currency mismatch", () => {
    expect(() =>
      evaluateSupplierEligibility({ ...supB, currency: "USD" }, 5000, "INR")
    ).toThrow();
  });
});

describe("Phase 2.3 — Financial Impact Engine", () => {
  it("separates totalActualLoss from revenueExposure", () => {
    const imp = calculateFinancialImpact({
      inventory: baseInventory,
      supplier: { ...supB, deliveryHours: 168 },
      elapsedHours: 2,
      includeApprovalDelay: false,
    });
    expect(imp.procurementCost.toFixed(2)).toBe("3250000.00");
    expect(imp.downtimeCost.toFixed(2)).toBe("2500000.00");
    expect(imp.totalActualLoss.toFixed(2)).toBe("5750000.00");
    expect(imp.revenueExposure.toFixed(2)).toBe("31245000.00");
    expect(calculateAvoidedCost("3250000", "2250000").toFixed(2)).toBe("1000000.00");
  });
});

describe("Phase 2.4 & 2.5 — VoI, Deadline & Targeted Evidence Request", () => {
  it("validates probability boundaries strictly", () => {
    expect(() => {
      validateProbabilities([]);
    }).toThrow();
    expect(() => {
      validateProbabilities([-0.1, 1.1]);
    }).toThrow();
    expect(() => {
      validateProbabilities([0.4, 0.4]);
    }).toThrow();
    expect(() => {
      validateProbabilities([0.7, 0.3]);
    }).not.toThrow();
  });

  it("handles exact deadline, 1s before, 1s after, and no fallback", () => {
    const exact = calculateDecisionDeadline({
      inventory: baseInventory,
      fallbackSupplier: supB,
      currentTimestampIso: "2026-12-21T18:00:00.000Z",
    });
    expect(exact.status).toBe("SAFE_WINDOW_OPEN");
    expect(exact.action).toBe("ACT_NOW");

    const before = calculateDecisionDeadline({
      inventory: baseInventory,
      fallbackSupplier: supB,
      currentTimestampIso: "2026-12-21T17:59:59.000Z",
      hasPositiveVoIRequest: true,
      topResponseHours: 0,
    });
    expect(before.status).toBe("SAFE_WINDOW_OPEN");
    expect(before.action).toBe("REQUEST_EVIDENCE");

    const after = calculateDecisionDeadline({
      inventory: baseInventory,
      fallbackSupplier: supB,
      currentTimestampIso: "2026-12-21T18:00:01.000Z",
    });
    expect(after.status).toBe("DEADLINE_EXPIRED");
    expect(after.action).toBe("ESCALATE");

    const none = calculateDecisionDeadline({
      inventory: baseInventory,
      fallbackSupplier: null,
      currentTimestampIso: T0,
    });
    expect(none.status).toBe("NO_FEASIBLE_FALLBACK");
    expect(none.action).toBe("ESCALATE");
  });

  it("marks late evidence requests infeasible and generates targeted draft questions", () => {
    const deadline = calculateDecisionDeadline({
      inventory: baseInventory,
      fallbackSupplier: supB,
      currentTimestampIso: T0,
    });
    const voi = evaluateValueOfInformation({
      inventory: baseInventory,
      suppliers: [supA, supB, supC],
      elapsedHours: 0,
      remainingDecisionHours: deadline.remainingDecisionHours,
      candidates: [
        {
          requestId: "REQ-LATE",
          supplierId: "SUP-C",
          missingField: "capacityUnits",
          responseHours: 24,
          evidenceAcquisitionCost: 10000,
          isSyntheticAssumption: true,
          outcomes: [
            {
              label: "Confirm",
              probability: "1.0",
              updatedSupplier: {
                ...supC,
                confirmedCapacityUnits: 5000,
                evidenceStatus: "VERIFIED",
                missingEvidenceFields: [],
              },
            },
          ],
        },
      ],
    });
    expect(voi.topRequest?.feasibleInWindow).toBe(false);
    expect(voi.recommendedAction).toBe("ACT_ON_BASELINE");

    const topRequest = voi.topRequest;
    expect(topRequest).not.toBeNull();
    if (!topRequest) return;
    const draft = generateTargetedEvidenceRequest({
      supplier: supC,
      componentId: "ECU-BRK-884",
      requiredQuantityUnits: 5000,
      rankedRequest: topRequest,
      deadline,
      currency: "INR",
    });
    expect(draft.status).toBe("DRAFT_ONLY");
    expect(draft.specificQuestion).toContain("5,000 units of ECU-BRK-884");
  });
});

describe("Phase 2.7 — Evidence Dependency Graph", () => {
  it("propagates breaks downstream and blocks cycles", () => {
    const g = new EvidenceDependencyGraph();
    g.addNode({ id: "D1", kind: "DOCUMENT", label: "Doc", version: 1, caseId: "C1", componentId: "ECU-BRK-884", status: "ACTIVE" });
    g.addNode({ id: "E1", kind: "VERIFIED_EVIDENCE", label: "Ev", version: 1, caseId: "C1", componentId: "ECU-BRK-884", supplierId: "SUP-B", field: "deliveryHours", value: 96, status: "ACTIVE" });
    g.addNode({ id: "A1", kind: "APPROVAL", label: "App", version: 1, caseId: "C1", componentId: "ECU-BRK-884", status: "ACTIVE" });
    g.addEdge("D1", "E1");
    g.addEdge("E1", "A1");

    expect(() => {
      g.addEdge("A1", "D1");
    }).toThrow();
    expect(() => {
      g.addEdge("MISSING", "A1");
    }).toThrow();

    const affected = g.findAffectedApprovals("SUP-B", "deliveryHours", { caseId: "C1", componentId: "ECU-BRK-884" });
    expect(affected.affectedApprovalIds).toEqual(["A1"]);
    expect(g.findAffectedApprovals("SUP-X", "other", { caseId: "C1", componentId: "ECU-BRK-884" }).affectedApprovalIds).toEqual([]);

    g.propagateBreak("E1", "BROKEN");
    expect(g.getNode("E1")?.status).toBe("BROKEN");
    expect(g.getNode("A1")?.status).toBe("STALE");
    expect(g.snapshot().edges.length).toBe(2);
  });
});
