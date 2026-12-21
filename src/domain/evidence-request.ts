import { formatMoney } from "./money.js";
import type { DecisionDeadlineResult } from "./deadline.js";
import type { RankedEvidenceRequest } from "./voi.js";
import type { CurrencyCode, SupplierProfile } from "./types.js";

export interface TargetedEvidenceRequestDraft {
  readonly status: "DRAFT_ONLY";
  readonly supplierId: string;
  readonly supplierName: string;
  readonly componentId: string;
  readonly missingEvidenceField: string;
  readonly requiredQuantityUnits: number;
  readonly specificQuestion: string;
  readonly responseDeadlineIso: string | null;
  readonly decisionAffected: string;
  readonly expectedNetVoI: string;
  readonly currency: CurrencyCode;
  readonly consequenceOfNonResponse: string;
  readonly supportingEvidenceIds: readonly string[];
}

const FIELD_QUESTION_MAP: Readonly<Record<string, (qty: number, componentId: string) => string>> = {
  capacityUnits: (qty, componentId) =>
    `Can you confirm certified allocation of ${qty.toLocaleString("en-US")} units of ${componentId} before the decision cutoff?`,
  confirmed_capacity_units: (qty, componentId) =>
    `Can you confirm binding production allocation of ${qty.toLocaleString("en-US")} units of ${componentId} before the decision cutoff?`,
  qualityCert: (_qty, componentId) =>
    `Can you provide a currently valid IATF 16949 / ISO 9001 quality certificate covering ${componentId} before the decision cutoff?`,
  quality_certificate: (_qty, componentId) =>
    `Can you provide a currently valid IATF 16949 / ISO 9001 quality certificate covering ${componentId} before the decision cutoff?`,
  deliveryHours: (_qty, componentId) =>
    `Can you confirm exact binding delivery lead time (in hours/days to plant dock) for ${componentId}?`,
  unitPrice: (qty, componentId) =>
    `Can you confirm a binding unit price quotation for ${qty.toLocaleString("en-US")} units of ${componentId}?`,
};

/**
 * Generates a structured draft clarification request strictly from deterministic
 * dependencies. NEVER sends emails or executes external procurement actions.
 */
export function generateTargetedEvidenceRequest(params: {
  supplier: SupplierProfile;
  componentId: string;
  requiredQuantityUnits: number;
  rankedRequest: RankedEvidenceRequest;
  deadline: DecisionDeadlineResult;
  currency: CurrencyCode;
}): TargetedEvidenceRequestDraft {
  const builder = FIELD_QUESTION_MAP[params.rankedRequest.missingField];
  const specificQuestion = builder
    ? builder(params.requiredQuantityUnits, params.componentId)
    : `Can you provide verified documentation for "${params.rankedRequest.missingField}" covering ${params.requiredQuantityUnits.toLocaleString("en-US")} units of ${params.componentId}?`;

  const fallbackLabel = params.deadline.fallbackSupplierId ?? "emergency escalation";
  const deadlineText = params.deadline.latestSafeDecisionTimestampIso;

  return {
    status: "DRAFT_ONLY",
    supplierId: params.supplier.id,
    supplierName: params.supplier.name,
    componentId: params.componentId,
    missingEvidenceField: params.rankedRequest.missingField,
    requiredQuantityUnits: params.requiredQuantityUnits,
    specificQuestion,
    responseDeadlineIso: deadlineText,
    decisionAffected: `${params.componentId} recovery supplier selection`,
    expectedNetVoI: formatMoney(params.rankedRequest.netVoI),
    currency: params.currency,
    consequenceOfNonResponse: deadlineText
      ? `If unconfirmed by ${deadlineText}, ProofShift escalates ${fallbackLabel} for human approval.`
      : `Escalation triggered immediately due to missing feasible fallback.`,
    supportingEvidenceIds: [...params.supplier.evidenceIds],
  };
}
