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
      })
      .strict(),
    policyAssumptions: PolicyAssumptionsSchema.optional(),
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
