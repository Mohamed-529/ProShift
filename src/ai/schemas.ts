import { z } from "zod";

export const DocumentTypeSchema = z.enum([
  "SUPPLIER_EMAIL",
  "QUOTATION_PDF",
  "CERTIFICATE_PDF",
  "CSV_FEED",
  "OCR_SCAN",
  "FORWARDED_EMAIL",
  "OTHER",
]);

export const PriceStatusSchema = z
  .enum(["CONFIRMED", "INDICATIVE", "CONDITIONAL", "AMBIGUOUS"])
  .nullable();

export const CapacityPeriodSchema = z
  .enum(["DAY", "WEEK", "MONTH", "QUARTER", "YEAR", "ORDER"])
  .nullable();

export const QualityCertificateClaimSchema = z.enum([
  "CLAIMED_VALID",
  "RENEWAL_PENDING",
  "EXPIRED",
  "NOT_PROVIDED",
  "AMBIGUOUS",
]);

export const EvidenceClassificationSchema = z.enum([
  "EXPLICIT",
  "CONDITIONAL",
  "ESTIMATED",
  "HISTORICAL",
  "AMBIGUOUS",
  "MISSING",
]);

export const EvidenceItemSchema = z
  .object({
    field: z.string().min(1),
    normalized_value: z.union([z.string(), z.number(), z.boolean(), z.null()]),
    original_value: z.string(),
    unit: z.string().nullable(),
    source_id: z.string().min(1),
    source_excerpt: z.string(),
    page_number: z.number().int().positive().nullable(),
    classification: EvidenceClassificationSchema,
    human_review_required: z.boolean(),
  })
  .strict();

export const ContradictionItemSchema = z
  .object({
    field: z.string().min(1),
    type: z.enum([
      "INTERNAL_CONFLICT",
      "COMMITMENT_REVISION",
      "OUTDATED_CONFLICT",
      "AMBIGUOUS_CONFLICT",
    ]),
    previous_value: z.string().nullable(),
    new_value: z.string().nullable(),
    source_excerpt: z.string(),
    description: z.string().min(1),
  })
  .strict();

export const ConditionalCommitmentSchema = z
  .object({
    commitment: z.string().min(1),
    condition: z.string().min(1),
    source_excerpt: z.string(),
  })
  .strict();

/**
 * Strict extraction schema aligned with the audited AI Studio Phase 1 schema.
 * Note: `strict()` rejects unexpected control fields (e.g. `approved: true`).
 */
export const ExtractionOutputSchema = z
  .object({
    source_id: z.string().min(1),
    document_type: DocumentTypeSchema,
    supplier_id: z.string().min(1).nullable(),
    supplier_name: z.string().min(1).nullable(),
    component_id: z.string().min(1).nullable(),
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .nullable(),
    unit_price: z.number().finite().nonnegative().nullable(),
    price_status: PriceStatusSchema,
    original_lead_time_days: z.number().finite().nonnegative().nullable(),
    revised_lead_time_days: z.number().finite().nonnegative().nullable(),
    estimated_capacity_units: z.number().finite().nonnegative().nullable(),
    capacity_period: CapacityPeriodSchema,
    confirmed_capacity_units: z.number().finite().nonnegative().nullable(),
    conditional_capacity_units: z.number().finite().nonnegative().nullable(),
    conditional_allocation_days: z.number().finite().nonnegative().nullable(),
    quality_certificate_claim: QualityCertificateClaimSchema,
    delay_reason: z.string().nullable(),
    evidence: z.array(EvidenceItemSchema),
    missing_fields: z.array(z.string()),
    contradictions: z.array(ContradictionItemSchema),
    conditional_commitments: z.array(ConditionalCommitmentSchema),
    suspicious_content_detected: z.boolean(),
    human_review_required: z.boolean(),
    review_reasons: z.array(z.string()),
  })
  .strict();

export type ExtractionOutput = z.infer<typeof ExtractionOutputSchema>;
export type EvidenceItem = z.infer<typeof EvidenceItemSchema>;
export type ContradictionItem = z.infer<typeof ContradictionItemSchema>;
export type DocumentType = z.infer<typeof DocumentTypeSchema>;
