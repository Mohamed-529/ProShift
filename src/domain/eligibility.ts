import { assertSameCurrency, Decimal, nonNegative } from "./money.js";
import type {
  CurrencyCode,
  EligibilityStatus,
  SupplierProfile,
} from "./types.js";

export interface SupplierEligibilityResult {
  readonly supplierId: string;
  readonly supplierName: string;
  readonly status: EligibilityStatus;
  readonly blockers: readonly string[];
  readonly conditionalReasons: readonly string[];
  readonly missingEvidenceFields: readonly string[];
}

/**
 * Deterministic policy engine evaluating supplier eligibility.
 * Never selects an ineligible supplier solely because it has a lower price.
 */
export function evaluateSupplierEligibility(
  supplier: SupplierProfile,
  requiredQuantityUnits: Decimal.Value,
  expectedCurrency: CurrencyCode
): SupplierEligibilityResult {
  const blockers: string[] = [];
  const conditionalReasons: string[] = [];
  const required = nonNegative(requiredQuantityUnits, "requiredQuantityUnits");

  if (supplier.currency !== expectedCurrency) {
    assertSameCurrency(expectedCurrency, supplier.currency, `supplier ${supplier.id}`);
  }

  if (supplier.evidenceStatus === "CONFLICT") {
    blockers.push("Unresolved evidence conflict on supplier record.");
  }
  if (supplier.evidenceStatus === "EXPIRED" || supplier.freshnessExpired) {
    blockers.push("Supporting supplier evidence is expired or stale.");
  }
  if (supplier.qualityCertStatus === "EXPIRED") {
    blockers.push("Quality certificate has expired.");
  } else if (supplier.qualityCertStatus === "CONFLICT") {
    blockers.push("Conflicting quality certification claims.");
  } else if (
    supplier.qualityCertStatus === "MISSING" ||
    supplier.qualityCertStatus === "UNVERIFIED"
  ) {
    conditionalReasons.push("Quality certification is missing or unverified.");
  }

  if (supplier.priceStatus === "AMBIGUOUS") {
    blockers.push("Unit price is ambiguous/conflicting.");
  } else if (supplier.priceStatus === "INDICATIVE" || supplier.priceStatus === "CONDITIONAL") {
    conditionalReasons.push(`Unit price status is ${supplier.priceStatus}, not binding.`);
  }

  if (supplier.confirmedCapacityUnits === null) {
    conditionalReasons.push("Confirmed production capacity is missing.");
  } else {
    const cap = nonNegative(supplier.confirmedCapacityUnits, `${supplier.id}.confirmedCapacityUnits`);
    if (cap.lt(required)) {
      blockers.push(
        `Confirmed capacity (${cap.toString()}) is below required quantity (${required.toString()}).`
      );
    }
  }

  if (supplier.missingEvidenceFields.length > 0) {
    for (const f of supplier.missingEvidenceFields) {
      conditionalReasons.push(`Missing required evidence: ${f}`);
    }
  }

  let status: EligibilityStatus;
  if (blockers.length > 0) {
    status = "BLOCKED";
  } else if (
    conditionalReasons.length > 0 ||
    supplier.evidenceStatus !== "VERIFIED" ||
    supplier.qualityCertStatus !== "VERIFIED"
  ) {
    status = "CONDITIONAL";
  } else {
    status = "ELIGIBLE";
  }

  return {
    supplierId: supplier.id,
    supplierName: supplier.name,
    status,
    blockers,
    conditionalReasons,
    missingEvidenceFields: [...supplier.missingEvidenceFields],
  };
}

export function evaluateAllSuppliers(
  suppliers: readonly SupplierProfile[],
  requiredQuantityUnits: Decimal.Value,
  expectedCurrency: CurrencyCode
): {
  results: SupplierEligibilityResult[];
  hasEligibleFallback: boolean;
  overallStatus: "READY" | "ESCALATION_REQUIRED";
} {
  const results = suppliers.map((s) =>
    evaluateSupplierEligibility(s, requiredQuantityUnits, expectedCurrency)
  );
  const hasEligibleFallback = results.some((r) => r.status === "ELIGIBLE");
  return {
    results,
    hasEligibleFallback,
    overallStatus: hasEligibleFallback ? "READY" : "ESCALATION_REQUIRED",
  };
}
