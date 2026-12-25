import { z } from "zod";

export const LoginSchema = z
  .object({
    email: z.email(),
    password: z.string().min(6).max(200),
  })
  .strict();

export const PolicyAssumptionsSchema = z
  .object({
    capacityResponseHours: z.number().nonnegative().default(4),
    capacityAcquisitionCost: z.number().nonnegative().default(10000),
    capacityConfirmProbability: z.string().regex(/^(?:0(?:\.\d+)?|1(?:\.0+)?)$/).default("0.7"),
    qualityCertResponseHours: z.number().nonnegative().default(6),
    qualityCertAcquisitionCost: z.number().nonnegative().default(15000),
    qualityCertConfirmProbability: z.string().regex(/^(?:0(?:\.\d+)?|1(?:\.0+)?)$/).default("0.5"),
  })
  .strict();

export const BomSkuSchema = z
  .object({
    skuId: z.string().min(2).max(40),
    skuName: z.string().min(2).max(140),
    componentsPerSku: z.number().positive().max(10_000),
    dailyDemandSkus: z.number().positive().max(1_000_000),
    contributionMarginPerSku: z.number().nonnegative().max(100_000_000),
    revenuePerSku: z.number().nonnegative().max(100_000_000),
    contractPenaltyPerUnservedSku: z.number().nonnegative().max(100_000_000).default(0),
    priorityOverride: z.enum(["CRITICAL", "STANDARD"]).default("STANDARD"),
  })
  .strict();

export const CreateCaseSchema = z
  .object({
    title: z.string().min(3).max(200),
    inventory: z
      .object({
        componentId: z.string().min(2).max(60),
        availableInventoryUnits: z.number().nonnegative(),
        dailyConsumptionUnits: z.number().positive(),
        operatingHoursPerDay: z.number().positive().max(24).default(24),
        requiredQuantityUnits: z.number().positive(),
        approvalDurationHours: z.number().nonnegative().default(2),
        safetyBufferHours: z.number().nonnegative().default(4),
        incidentTimestampIso: z.iso.datetime(),
        downtimeCostPerHour: z.number().nonnegative(),
        revenueExposurePerUnit: z.number().nonnegative(),
        currency: z.string().regex(/^[A-Z]{3}$/).default("INR"),
        isSyntheticAssumption: z.boolean().default(true),
        plantCity: z.string().min(2).max(80).optional(),
      })
      .strict(),
    policyAssumptions: PolicyAssumptionsSchema.optional(),
    bomSkus: z.array(BomSkuSchema).max(50).optional(),
  })
  .strict();

export const PatchCaseSchema = z
  .object({
    expectedVersion: z.number().int().positive(),
    title: z.string().min(3).max(200),
  })
  .strict();

export const UpsertSupplierSchema = z
  .object({
    id: z.string().min(2).max(40),
    name: z.string().min(2).max(160),
    currency: z.string().regex(/^[A-Z]{3}$/).default("INR"),
    unitPrice: z.number().nonnegative(),
    deliveryHours: z.number().nonnegative(),
    expeditingCost: z.number().nonnegative().optional(),
    confirmedCapacityUnits: z.number().nonnegative().nullable(),
    qualityCertStatus: z.enum(["VERIFIED", "UNVERIFIED", "CONFLICT", "MISSING", "EXPIRED", "SUPERSEDED"]),
    priceStatus: z.enum(["CONFIRMED", "INDICATIVE", "CONDITIONAL", "AMBIGUOUS"]),
    evidenceStatus: z.enum(["VERIFIED", "UNVERIFIED", "CONFLICT", "MISSING", "EXPIRED", "SUPERSEDED"]),
    missingEvidenceFields: z.array(z.string()).default([]),
    evidenceIds: z.array(z.string()).default([]),
    moqUnits: z.number().int().nonnegative().optional(),
    lotSizeUnits: z.number().int().positive().optional(),
    toolingSetupCost: z.number().nonnegative().optional(),
    freightPerUnit: z.number().nonnegative().optional(),
    dutyTaxPct: z.number().nonnegative().max(100).optional(),
    originCity: z.string().min(2).max(80).optional(),
    corridorMode: z.enum(["SEA", "AIR", "ROAD"]).optional(),
  })
  .strict();

export const UpdateCaseBomSchema = z
  .object({
    skus: z.array(BomSkuSchema).min(1).max(50).optional(),
    csvContent: z.string().min(10).max(200_000).optional(),
    planningHorizonHours: z.number().positive().max(2160).optional(),
  })
  .strict();

export const CreateQuoteLinkSchema = z
  .object({
    supplierId: z.string().min(2).max(40),
    expiresInHours: z.number().positive().max(336).default(24),
  })
  .strict();

export const PublicSubmitSupplierQuoteSchema = z
  .object({
    unitPrice: z.number().positive().max(100_000_000),
    confirmedCapacityUnits: z.number().int().positive().max(100_000_000),
    deliveryHours: z.number().positive().max(8760),
    qualityCertConfirmed: z.boolean().default(false),
    notes: z.string().max(10_000).default(""),
    useLiveGemini: z.boolean().optional(),
  })
  .strict();

export const IngestRawTextSchema = z
  .object({
    filename: z.string().min(1).max(160).default("supplier-email.eml"),
    content: z.string().min(1).max(500_000),
    declaredType: z
      .enum(["SUPPLIER_EMAIL", "QUOTATION_PDF", "CERTIFICATE_PDF", "CSV_FEED", "OCR_SCAN", "FORWARDED_EMAIL", "OTHER"])
      .optional(),
    useLiveGemini: z.boolean().optional(),
    elapsedHours: z.number().nonnegative().optional(),
    timestampIso: z.iso.datetime().optional(),
  })
  .strict();

export const VerifyEvidenceSchema = z
  .object({
    reason: z.string().min(3).max(500),
    elapsedHours: z.number().nonnegative().optional(),
    timestampIso: z.iso.datetime().optional(),
    idempotencyKey: z.string().min(4).max(120).optional(),
  })
  .strict();

export const AnalyzeCaseSchema = z
  .object({
    currentTimestampIso: z.iso.datetime().optional(),
    elapsedHours: z.number().nonnegative().optional(),
  })
  .strict();

export const EvidenceRequestDraftSchema = z
  .object({
    language: z.enum(["EN", "TA"]).default("EN"),
  })
  .strict();

export const ApproveCaseSchema = z
  .object({
    supplierId: z.string().min(2).max(40),
    expectedVersion: z.number().int().positive(),
    reason: z.string().min(3).max(500),
    elapsedHours: z.number().nonnegative().optional(),
    timestampIso: z.iso.datetime().optional(),
    idempotencyKey: z.string().min(4).max(120).optional(),
    approvedStrategy: z
      .enum(["ACCEPT_DELAY", "EXPEDITE_ALL", "MINIMUM_SAFE_BRIDGE", "CUSTOM_QUANTITY"])
      .optional(),
    approvedExpediteUnits: z.number().int().nonnegative().optional(),
  })
  .strict();

export const RejectCaseSchema = z
  .object({
    expectedVersion: z.number().int().positive(),
    reason: z.string().min(3).max(500),
    timestampIso: z.iso.datetime().optional(),
  })
  .strict();

export const ExecuteCaseSchema = z
  .object({
    expectedVersion: z.number().int().positive(),
    reason: z.string().min(3).max(500),
    timestampIso: z.iso.datetime().optional(),
    idempotencyKey: z.string().min(4).max(120).optional(),
  })
  .strict();

export const DemoSeedSchema = z
  .object({
    orgId: z.string().min(2).max(60).default("ORG-DEMO-CHENNAI"),
    demoPassword: z.string().min(8).max(100),
  })
  .strict();

export const DemoSimulateEmailSchema = z
  .object({
    caseId: z.string().min(2).max(60).default("CASE-ECU-BRK-884"),
    rawEmail: z.string().min(10).max(50_000).optional(),
    useLiveGemini: z.boolean().optional(),
    timestampIso: z.iso.datetime().optional(),
  })
  .strict();
