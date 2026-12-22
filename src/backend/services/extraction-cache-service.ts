import { createHash } from "node:crypto";
import type { Db } from "mongodb";
import { extractWithGemini, type GeminiAdapterConfig } from "../../ai/gemini-adapter.js";
import type { ExtractionInput } from "../../ai/offline-adapter.js";
import { PROMPT_VERSION } from "../../ai/prompts.js";
import type { ExtractionOutput } from "../../ai/schemas.js";
import {
  validateExtractionOutput,
  type ProvenanceValidationResult,
} from "../../ai/validator.js";
import { canonicalJson } from "../../domain/recovery-pack.js";

const EXTRACTION_SCHEMA_VERSION = "1.0.0";
const MAX_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour hard cap
const MAX_MEMORY_CACHE_ENTRIES = 200;

export type ReliableExtractionMode =
  | "LIVE_GEMINI"
  | "GEMINI_FALLBACK"
  | "VALIDATED_CACHE"
  | "PROVIDER_UNAVAILABLE";

interface CachedExtractionDoc {
  orgId: string;
  cacheKey: string;
  model: string;
  schemaVersion: string;
  extractorVersion: string;
  extraction: ExtractionOutput;
  createdAtIso: string;
  expiresAt: Date;
}

const memCache = new Map<string, { doc: CachedExtractionDoc; expiresAtMs: number }>();
const inFlightRequests = new Map<
  string,
  Promise<{
    status: "OK" | "PROVIDER_UNCONFIGURED" | "PROVIDER_ERROR" | "QUOTA_EXHAUSTED" | "VALIDATION_FAILED";
    extractionMode: ReliableExtractionMode;
    validation: ProvenanceValidationResult | null;
    errorMessage: string | null;
    attempts: number;
    cacheHit: boolean;
  }>
>();

export function clearInMemoryExtractionCache(): void {
  memCache.clear();
}

export function computeExtractionCacheKey(params: {
  orgId: string;
  document: string;
  supplierRegistry: Record<string, string>;
  requiredFields: readonly string[];
  model: string;
  schemaVersion?: string;
  extractorVersion?: string;
}): string {
  const sortedRegistry = Object.entries(params.supplierRegistry)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, name]) => [id, name]);
  const sortedFields = [...params.requiredFields].sort();
  return createHash("sha256")
    .update(
      canonicalJson({
        orgId: params.orgId,
        normalizedDocument: params.document.replace(/\r\n/g, "\n").trim(),
        supplierRegistry: sortedRegistry,
        requiredFields: sortedFields,
        model: params.model,
        schemaVersion: params.schemaVersion ?? EXTRACTION_SCHEMA_VERSION,
        extractorVersion: params.extractorVersion ?? PROMPT_VERSION,
      }),
      "utf8"
    )
    .digest("hex");
}

function revalidateCachedOutput(
  cached: ExtractionOutput,
  input: ExtractionInput
): ProvenanceValidationResult {
  const rebound: ExtractionOutput = {
    ...cached,
    source_id: input.source_id,
    evidence: cached.evidence.map((ev) => ({
      ...ev,
      source_id: input.source_id,
    })),
  };
  return validateExtractionOutput(rebound, {
    sourceId: input.source_id,
    registry: input.supplier_registry,
    rawDocument: input.document,
  });
}

export async function extractWithReliableGeminiCache(
  db: Db,
  params: {
    orgId: string;
    input: ExtractionInput;
    ttlMs?: number;
  },
  config: GeminiAdapterConfig = {}
): Promise<{
  status: "OK" | "PROVIDER_UNCONFIGURED" | "PROVIDER_ERROR" | "QUOTA_EXHAUSTED" | "VALIDATION_FAILED";
  extractionMode: ReliableExtractionMode;
  validation: ProvenanceValidationResult | null;
  errorMessage: string | null;
  attempts: number;
  cacheHit: boolean;
  providerCallsAvoided: number;
  latencyMs: number;
}> {
  const t0 = performance.now();
  const model = config.model ?? process.env["GEMINI_MODEL"] ?? "gemini-3.5-flash-lite";
  const ttlMs = Math.min(MAX_CACHE_TTL_MS, Math.max(1_000, params.ttlMs ?? MAX_CACHE_TTL_MS));
  const cacheKey = computeExtractionCacheKey({
    orgId: params.orgId,
    document: params.input.document,
    supplierRegistry: params.input.supplier_registry,
    requiredFields: params.input.required_fields,
    model,
  });
  const scopedKey = `${params.orgId}::${cacheKey}`;

  // 1. Bounded in-memory acceleration (always revalidates grounding against current input)
  const memEntry = memCache.get(scopedKey);
  if (memEntry && memEntry.expiresAtMs > Date.now()) {
    const reval = revalidateCachedOutput(memEntry.doc.extraction, params.input);
    if (reval.valid) {
      return {
        status: "OK",
        extractionMode: "VALIDATED_CACHE",
        validation: reval,
        errorMessage: null,
        attempts: 0,
        cacheHit: true,
        providerCallsAvoided: 1,
        latencyMs: Math.max(1, Math.round(performance.now() - t0)),
      };
    }
    memCache.delete(scopedKey);
  }

  // 2. Concurrent identical-request deduplication (registered synchronously before any await!)
  const existingInFlight = inFlightRequests.get(scopedKey);
  if (existingInFlight) {
    const shared = await existingInFlight;
    const reval =
      shared.status === "OK" && shared.validation?.data
        ? revalidateCachedOutput(shared.validation.data, params.input)
        : shared.validation;
    return {
      status: shared.status,
      extractionMode: shared.status === "OK" ? "VALIDATED_CACHE" : shared.extractionMode,
      validation: reval,
      errorMessage: shared.errorMessage,
      attempts: 0,
      cacheHit: shared.status === "OK",
      providerCallsAvoided: shared.status === "OK" ? 1 : 0,
      latencyMs: Math.max(1, Math.round(performance.now() - t0)),
    };
  }

  const cacheCol = db.collection<CachedExtractionDoc>("ai_extraction_cache");
  const work = (async () => {
    // 3. MongoDB TTL cache lookup (tenant-scoped, expiresAt > now)
    const mongoHit = await cacheCol.findOne({
      orgId: params.orgId,
      cacheKey,
      expiresAt: { $gt: new Date() },
    });
    if (mongoHit) {
      const reval = revalidateCachedOutput(mongoHit.extraction, params.input);
      if (reval.valid) {
        if (memCache.size >= MAX_MEMORY_CACHE_ENTRIES) {
          const firstKey = memCache.keys().next().value;
          if (firstKey) memCache.delete(firstKey);
        }
        memCache.set(scopedKey, { doc: mongoHit, expiresAtMs: mongoHit.expiresAt.getTime() });
        return {
          status: "OK" as const,
          extractionMode: "VALIDATED_CACHE" as ReliableExtractionMode,
          validation: reval,
          errorMessage: null,
          attempts: 0,
          cacheHit: true,
        };
      }
    }

    const gemRes = await extractWithGemini(params.input, config);
    if (gemRes.status === "OK" && gemRes.validation?.valid && gemRes.validation.data) {
      const expiresAt = new Date(Date.now() + ttlMs);
      const doc: CachedExtractionDoc = {
        orgId: params.orgId,
        cacheKey,
        model: gemRes.modelUsed ?? model,
        schemaVersion: EXTRACTION_SCHEMA_VERSION,
        extractorVersion: PROMPT_VERSION,
        extraction: gemRes.validation.data,
        createdAtIso: new Date().toISOString(),
        expiresAt,
      };
      await cacheCol.replaceOne({ orgId: params.orgId, cacheKey }, doc, { upsert: true });
      if (memCache.size >= MAX_MEMORY_CACHE_ENTRIES) {
        const firstKey = memCache.keys().next().value;
        if (firstKey) memCache.delete(firstKey);
      }
      memCache.set(scopedKey, { doc, expiresAtMs: expiresAt.getTime() });
      return {
        status: gemRes.status,
        extractionMode: (gemRes.mode === "GEMINI_FALLBACK" ? "GEMINI_FALLBACK" : "LIVE_GEMINI") as ReliableExtractionMode,
        validation: gemRes.validation,
        errorMessage: null,
        attempts: gemRes.attempts,
        cacheHit: false,
      };
    }
    return {
      status: gemRes.status,
      extractionMode: "PROVIDER_UNAVAILABLE" as ReliableExtractionMode,
      validation: gemRes.validation,
      errorMessage: gemRes.errorMessage,
      attempts: gemRes.attempts,
      cacheHit: false,
    };
  })().finally(() => {
    inFlightRequests.delete(scopedKey);
  });

  inFlightRequests.set(scopedKey, work);
  const finalRes = await work;
  return {
    ...finalRes,
    providerCallsAvoided: finalRes.cacheHit ? 1 : 0,
    latencyMs: Math.max(1, Math.round(performance.now() - t0)),
  };
}
