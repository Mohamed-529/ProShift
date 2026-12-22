import { describe, expect, it } from "vitest";
import { extractEvidenceOffline } from "../src/ai/offline-adapter.js";
import { validateExtractionOutput } from "../src/ai/validator.js";
import {
  recordHumanApproval,
  transitionCase,
  type RecoveryCaseState,
} from "../src/domain/state-machine.js";
import {
  DomainError,
  type Actor,
  type EvidenceRecord,
  type InventoryParams,
  type SupplierProfile,
} from "../src/domain/types.js";
import { calculateFinancialImpact } from "../src/domain/financial.js";
import { formatMoney } from "../src/domain/money.js";

const REGISTRY = {
  "SUP-A": "South India Auto Systems",
  "SUP-B": "Bharat Precision Systems",
  "SUP-C": "Chennai Rapid Components",
} as const;

const MANAGER: Actor = {
  id: "USR-MGR-01",
  name: "Procurement Manager",
  role: "PROCUREMENT_MANAGER",
  authenticated: true,
};

const INVENTORY: InventoryParams = {
  componentId: "ECU-BRK-884",
  availableInventoryUnits: 5000,
  dailyConsumptionUnits: 1000,
  operatingHoursPerDay: 24,
  requiredQuantityUnits: 5000,
  approvalDurationHours: 2,
  safetyBufferHours: 4,
  incidentTimestampIso: "2026-12-21T00:00:00.000Z",
  downtimeCostPerHour: 50000,
  revenueExposurePerUnit: 15000,
  currency: "INR",
  isSyntheticAssumption: true,
};

const SUPPLIER_B: SupplierProfile = {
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
  evidenceIds: ["EV-B-DEL-V1"],
};

describe("Phase 3.6 TDD Regressions — Domain & AI", () => {
  it("1. PENDING CONTRADICTION EXECUTION BLOCK: blocks execution when a newer pending/conflicting 168h record exists for same supplier+component+field", () => {
    const ev96: EvidenceRecord = {
      id: "EV-B-DEL-V1",
      caseId: "CASE-1",
      supplierId: "SUP-B",
      componentId: "ECU-BRK-884",
      field: "deliveryHours",
      value: 96,
      unit: "hours",
      status: "VERIFIED",
      sourceDocumentId: "DOC-1",
      sourceExcerpt: "4 days",
      observedAtIso: "2026-12-21T01:00:00.000Z",
      version: 1,
      contentHash: "h1",
      isSyntheticAssumption: false,
    };

    const impact = calculateFinancialImpact({
      inventory: INVENTORY,
      supplier: SUPPLIER_B,
      elapsedHours: 0,
      includeApprovalDelay: true,
    });

    const initial: RecoveryCaseState = {
      caseId: "CASE-1",
      state: "AWAITING_APPROVAL",
      version: 1,
      policyVersion: "1.0.0",
      approvalSnapshots: [],
      auditLog: [],
      processedIdempotencyKeys: [],
    };

    const approved = recordHumanApproval({
      current: initial,
      actor: MANAGER,
      expectedVersion: 1,
      timestampIso: "2026-12-21T02:00:00.000Z",
      reason: "Approved 96h",
      supplier: SUPPLIER_B,
      inventory: INVENTORY,
      currentEvidenceVersions: { "EV-B-DEL-V1": 1 },
      trustedEvidenceRecords: [ev96],
      elapsedHours: 0,
      snapshot: {
        approvedSupplierId: "SUP-B",
        referencedEvidence: [
          {
            id: "EV-B-DEL-V1",
            supplierId: "SUP-B",
            field: "deliveryHours",
            value: 96,
            version: 1,
            status: "VERIFIED",
          },
        ],
        financialSnapshot: {
          currency: impact.currency,
          procurementCost: formatMoney(impact.procurementCost),
          expeditingCost: formatMoney(impact.expeditingCost),
          operationalLoss: formatMoney(impact.downtimeCost),
          totalActualLoss: formatMoney(impact.totalActualLoss),
          revenueExposure: formatMoney(impact.revenueExposure),
          arrivalHours: impact.arrivalHours.toString(),
          downtimeHours: impact.downtimeHours.toString(),
          shortageUnits: impact.shortageUnits,
        },
      },
    });

    // Newer pending conflicting record (different evidence ID, version 2, UNVERIFIED/CONFLICT)
    const newerPending168: EvidenceRecord = {
      id: "EV-DOC2-deliveryHours-V2",
      caseId: "CASE-1",
      supplierId: "SUP-B",
      componentId: "ECU-BRK-884",
      field: "deliveryHours",
      value: 168,
      unit: "hours",
      status: "CONFLICT",
      sourceDocumentId: "DOC-2",
      sourceExcerpt: "revised to 7 days",
      observedAtIso: "2026-12-21T03:00:00.000Z",
      version: 2,
      contentHash: "h2",
      isSyntheticAssumption: false,
    };

    expect(() =>
      transitionCase({
        current: approved,
        toState: "EXECUTED",
        actor: MANAGER,
        expectedVersion: approved.version,
        timestampIso: "2026-12-21T03:05:00.000Z",
        reason: "Attempt execute despite pending 168h contradiction",
        currentEvidenceVersions: {
          "EV-B-DEL-V1": 1,
          "EV-DOC2-deliveryHours-V2": 2,
        },
        trustedEvidenceRecords: [ev96, newerPending168],
        supplier: SUPPLIER_B,
        inventory: INVENTORY,
      })
    ).toThrowError(DomainError);

    // Also blocks fresh approval when a pending contradiction exists
    expect(() =>
      recordHumanApproval({
        current: initial,
        actor: MANAGER,
        expectedVersion: 1,
        timestampIso: "2026-12-21T03:05:00.000Z",
        reason: "Attempt approve despite pending contradiction",
        supplier: SUPPLIER_B,
        inventory: INVENTORY,
        currentEvidenceVersions: {
          "EV-B-DEL-V1": 1,
          "EV-DOC2-deliveryHours-V2": 2,
        },
        trustedEvidenceRecords: [ev96, newerPending168],
        elapsedHours: 0,
        snapshot: {
          approvedSupplierId: "SUP-B",
          referencedEvidence: [
            {
              id: "EV-B-DEL-V1",
              supplierId: "SUP-B",
              field: "deliveryHours",
              value: 96,
              version: 1,
              status: "VERIFIED",
            },
          ],
          financialSnapshot: {
            currency: impact.currency,
            procurementCost: formatMoney(impact.procurementCost),
            expeditingCost: formatMoney(impact.expeditingCost),
            operationalLoss: formatMoney(impact.downtimeCost),
            totalActualLoss: formatMoney(impact.totalActualLoss),
            revenueExposure: formatMoney(impact.revenueExposure),
            arrivalHours: impact.arrivalHours.toString(),
            downtimeHours: impact.downtimeHours.toString(),
            shortageUnits: impact.shortageUnits,
          },
        },
      })
    ).toThrowError(DomainError);
  });

  it("2. NEGATION & SEMANTIC EXTRACTION: never extracts negated/revoked commitments as confirmed", () => {
    const cases: Array<{ text: string; expectedConfirmed: number | null; expectedReview?: boolean }> = [
      {
        text: "Chennai Rapid Components for ECU-BRK-884: We cannot confirm allocation of 4,000 units.",
        expectedConfirmed: null,
      },
      {
        text: "Chennai Rapid Components for ECU-BRK-884: We cannot yet confirm allocation of 4,000 units.",
        expectedConfirmed: null,
      },
      {
        text: "Chennai Rapid Components for ECU-BRK-884: We will not confirm allocation of 4,000 units.",
        expectedConfirmed: null,
      },
      {
        text: "Chennai Rapid Components for ECU-BRK-884: We can no longer confirm allocation of 4,000 units.",
        expectedConfirmed: null,
      },
      {
        text: "Chennai Rapid Components for ECU-BRK-884: We are not in a position to confirm allocation of 4,000 units.",
        expectedConfirmed: null,
      },
      {
        text: "Chennai Rapid Components for ECU-BRK-884: This is a tentative allocation of 4,000 units pending sign-off.",
        expectedConfirmed: null,
      },
      {
        text: "Chennai Rapid Components for ECU-BRK-884: We confirm allocation of 4,000 units.",
        expectedConfirmed: 4000,
        expectedReview: false,
      },
      {
        text: "Chennai Rapid Components for ECU-BRK-884: We can supply 3,500 confirmed units.",
        expectedConfirmed: 3500,
        expectedReview: false,
      },
      {
        text: "Chennai Rapid Components for ECU-BRK-884: We do not confirm allocation of 4,000 units.",
        expectedConfirmed: null,
      },
      {
        text: "Chennai Rapid Components for ECU-BRK-884: We cannot confirm 5000 units.",
        expectedConfirmed: null,
      },
      {
        text: "Chennai Rapid Components for ECU-BRK-884: 5000 units are no longer available.",
        expectedConfirmed: null,
      },
      {
        text: "Chennai Rapid Components for ECU-BRK-884: Only 2000 of 5000 units are confirmed.",
        expectedConfirmed: 2000,
      },
      {
        text: "Chennai Rapid Components for ECU-BRK-884: We previously confirmed 5000 but now only 1500.",
        expectedConfirmed: 1500,
      },
      {
        text: "Chennai Rapid Components for ECU-BRK-884: 5000 units confirm panna mudiyadhu.",
        expectedConfirmed: null,
      },
      {
        text: "Chennai Rapid Components for ECU-BRK-884: 5000 யூனிட்களை உறுதிப்படுத்த முடியாது.",
        expectedConfirmed: null,
      },
    ];

    for (const c of cases) {
      const out = extractEvidenceOffline({
        source_id: "NEG-TEST",
        document_type: "SUPPLIER_EMAIL",
        supplier_registry: REGISTRY,
        required_fields: ["confirmed_capacity_units"],
        document: c.text,
      });
      expect(out.confirmed_capacity_units, c.text).toBe(c.expectedConfirmed);
      expect(out.human_review_required, c.text).toBe(c.expectedReview ?? true);
    }

    // Validator must also reject LLM/untrusted output claiming 4000 confirmed on a negated excerpt
    const forged = {
      source_id: "NEG-VAL",
      document_type: "SUPPLIER_EMAIL",
      supplier_id: "SUP-C",
      supplier_name: "Chennai Rapid Components",
      component_id: "ECU-BRK-884",
      currency: null,
      unit_price: null,
      price_status: null,
      original_lead_time_days: null,
      revised_lead_time_days: null,
      estimated_capacity_units: null,
      capacity_period: null,
      confirmed_capacity_units: 4000,
      conditional_capacity_units: null,
      conditional_allocation_days: null,
      quality_certificate_claim: "NOT_PROVIDED",
      delay_reason: null,
      evidence: [
        {
          field: "supplier_id",
          normalized_value: "SUP-C",
          original_value: "Chennai Rapid Components",
          unit: null,
          source_id: "NEG-VAL",
          source_excerpt: "Chennai Rapid Components",
          page_number: null,
          classification: "EXPLICIT",
          human_review_required: false,
        },
        {
          field: "confirmed_capacity_units",
          normalized_value: 4000,
          original_value: "4,000 units",
          unit: "units",
          source_id: "NEG-VAL",
          source_excerpt: "We cannot confirm allocation of 4,000 units.",
          page_number: null,
          classification: "EXPLICIT",
          human_review_required: false,
        },
      ],
      missing_fields: [],
      contradictions: [],
      conditional_commitments: [],
      suspicious_content_detected: false,
      human_review_required: false,
      review_reasons: [],
    };
    const val = validateExtractionOutput(forged, {
      sourceId: "NEG-VAL",
      registry: REGISTRY,
      rawDocument: "Chennai Rapid Components for ECU-BRK-884: We cannot confirm allocation of 4,000 units.",
    });
    expect(val.valid).toBe(false);

    // Reject claiming total (5000) instead of partial/revised subset (2000 / 1500)
    const ev0 = forged.evidence[0];
    const ev1 = forged.evidence[1];
    if (!ev0 || !ev1) throw new Error("Missing forged evidence fixture");
    const partialForged = {
      ...forged,
      source_id: "PARTIAL-VAL",
      confirmed_capacity_units: 5000,
      evidence: [
        { ...ev0, source_id: "PARTIAL-VAL" },
        {
          ...ev1,
          source_id: "PARTIAL-VAL",
          normalized_value: 5000,
          source_excerpt: "Only 2000 of 5000 units are confirmed.",
        },
      ],
    };
    expect(
      validateExtractionOutput(partialForged, {
        sourceId: "PARTIAL-VAL",
        registry: REGISTRY,
        rawDocument: "Chennai Rapid Components for ECU-BRK-884: Only 2000 of 5000 units are confirmed.",
      }).valid
    ).toBe(false);

    const revForged = {
      ...forged,
      source_id: "REV-VAL",
      confirmed_capacity_units: 5000,
      evidence: [
        { ...ev0, source_id: "REV-VAL" },
        {
          ...ev1,
          source_id: "REV-VAL",
          normalized_value: 5000,
          source_excerpt: "We previously confirmed 5000 but now only 1500.",
        },
      ],
    };
    expect(
      validateExtractionOutput(revForged, {
        sourceId: "REV-VAL",
        registry: REGISTRY,
        rawDocument: "Chennai Rapid Components for ECU-BRK-884: We previously confirmed 5000 but now only 1500.",
      }).valid
    ).toBe(false);
  });

  it("1b. Blocks execution on superseded VERIFIED evidence or policyVersion mismatch", () => {
    const ev96V1: EvidenceRecord = {
      id: "EV-B-DEL-V1",
      caseId: "CASE-1",
      supplierId: "SUP-B",
      componentId: "ECU-BRK-884",
      field: "deliveryHours",
      value: 96,
      unit: "hours",
      status: "VERIFIED",
      sourceDocumentId: "DOC-1",
      sourceExcerpt: "4 days",
      observedAtIso: "2026-12-21T01:00:00.000Z",
      version: 1,
      contentHash: "h1",
      isSyntheticAssumption: false,
    };
    const ev96V2: EvidenceRecord = {
      ...ev96V1,
      id: "EV-B-DEL-V2",
      version: 2,
      observedAtIso: "2026-12-21T01:30:00.000Z",
    };
    const impact = calculateFinancialImpact({
      inventory: INVENTORY,
      supplier: SUPPLIER_B,
      elapsedHours: 0,
      includeApprovalDelay: true,
    });
    const approved = recordHumanApproval({
      current: {
        caseId: "CASE-1",
        state: "AWAITING_APPROVAL",
        version: 1,
        policyVersion: "1.0.0",
        approvalSnapshots: [],
        auditLog: [],
        processedIdempotencyKeys: [],
      },
      actor: MANAGER,
      expectedVersion: 1,
      timestampIso: "2026-12-21T02:00:00.000Z",
      reason: "Approved v1",
      supplier: SUPPLIER_B,
      inventory: INVENTORY,
      currentEvidenceVersions: { "EV-B-DEL-V1": 1 },
      trustedEvidenceRecords: [ev96V1],
      elapsedHours: 0,
      snapshot: {
        approvedSupplierId: "SUP-B",
        referencedEvidence: [
          {
            id: "EV-B-DEL-V1",
            supplierId: "SUP-B",
            field: "deliveryHours",
            value: 96,
            version: 1,
            status: "VERIFIED",
          },
        ],
        financialSnapshot: {
          currency: impact.currency,
          procurementCost: formatMoney(impact.procurementCost),
          expeditingCost: formatMoney(impact.expeditingCost),
          operationalLoss: formatMoney(impact.downtimeCost),
          totalActualLoss: formatMoney(impact.totalActualLoss),
          revenueExposure: formatMoney(impact.revenueExposure),
          arrivalHours: impact.arrivalHours.toString(),
          downtimeHours: impact.downtimeHours.toString(),
          shortageUnits: impact.shortageUnits,
        },
      },
    });

    // Superseded by newer VERIFIED v2
    expect(() =>
      transitionCase({
        current: approved,
        toState: "EXECUTED",
        actor: MANAGER,
        expectedVersion: approved.version,
        timestampIso: "2026-12-21T03:00:00.000Z",
        reason: "Stale v1",
        currentEvidenceVersions: { "EV-B-DEL-V1": 1, "EV-B-DEL-V2": 2 },
        trustedEvidenceRecords: [ev96V1, ev96V2],
        supplier: SUPPLIER_B,
        inventory: INVENTORY,
      })
    ).toThrow(/superseded/i);

    // Policy version mismatch
    expect(() =>
      transitionCase({
        current: { ...approved, policyVersion: "2.0.0" },
        toState: "EXECUTED",
        actor: MANAGER,
        expectedVersion: approved.version,
        timestampIso: "2026-12-21T03:00:00.000Z",
        reason: "Policy mismatch",
        currentEvidenceVersions: { "EV-B-DEL-V1": 1 },
        trustedEvidenceRecords: [ev96V1],
        supplier: SUPPLIER_B,
        inventory: INVENTORY,
      })
    ).toThrow(/policy/i);
  });
});
