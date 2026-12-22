import { randomUUID } from "node:crypto";
import type { Db } from "mongodb";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getConfig } from "../src/backend/config.js";
import { closeAllMongoClients, getDb } from "../src/backend/db.js";
import { extractWithGemini } from "../src/ai/gemini-adapter.js";
import { extractEvidenceOffline } from "../src/ai/offline-adapter.js";
import {
  clearInMemoryExtractionCache,
  computeExtractionCacheKey,
  extractWithReliableGeminiCache,
} from "../src/backend/services/extraction-cache-service.js";

describe("Phase 5.1 — Gemini Reliability & Extraction Cache", () => {
  const cfg = getConfig();
  const hasMongo = Boolean(cfg.mongoUri);
  const dbName = `${cfg.dbName}_gcache_${randomUUID().slice(0, 6)}`;
  let db: Db;

  const sampleDoc = "Bharat Precision Systems (SUP-B) confirms 5,000 units for ECU-BRK-884 at ₹650 per unit with 4 days lead time.";
  const sampleRegistry = { "SUP-B": "Bharat Precision Systems", "SUP-C": "Coimbatore FastCast" };
  const requiredFields = ["supplier_id", "component_id", "unit_price", "confirmed_capacity_units", "revised_lead_time_days"];

  const validJsonFor = (sourceId: string) =>
    JSON.stringify(
      extractEvidenceOffline({
        source_id: sourceId,
        document_type: "SUPPLIER_EMAIL",
        supplier_registry: sampleRegistry,
        required_fields: requiredFields,
        document: sampleDoc,
      })
    );

  beforeAll(async () => {
    if (!hasMongo) return;
    db = await getDb(dbName);
  }, 60_000);

  afterAll(async () => {
    if (!hasMongo) return;
    await (db as Db | undefined)?.dropDatabase();
    await closeAllMongoClients();
  }, 30_000);

  it("computes tenant- and version-sensitive SHA-256 cache keys", () => {
    const base = computeExtractionCacheKey({
      orgId: "ORG-A",
      document: sampleDoc,
      supplierRegistry: sampleRegistry,
      requiredFields,
      model: "gemini-3.5-flash-lite",
      extractorVersion: "v1",
    });
    const diffOrg = computeExtractionCacheKey({
      orgId: "ORG-B",
      document: sampleDoc,
      supplierRegistry: sampleRegistry,
      requiredFields,
      model: "gemini-3.5-flash-lite",
      extractorVersion: "v1",
    });
    const diffReg = computeExtractionCacheKey({
      orgId: "ORG-A",
      document: sampleDoc,
      supplierRegistry: { ...sampleRegistry, "SUP-D": "Extra Supplier" },
      requiredFields,
      model: "gemini-3.5-flash-lite",
      extractorVersion: "v1",
    });
    const diffDoc = computeExtractionCacheKey({
      orgId: "ORG-A",
      document: `${sampleDoc} Updated.`,
      supplierRegistry: sampleRegistry,
      requiredFields,
      model: "gemini-3.5-flash-lite",
      extractorVersion: "v1",
    });
    const diffVer = computeExtractionCacheKey({
      orgId: "ORG-A",
      document: sampleDoc,
      supplierRegistry: sampleRegistry,
      requiredFields,
      model: "gemini-3.5-flash-lite",
      extractorVersion: "v2",
    });
    expect(new Set([base, diffOrg, diffReg, diffDoc, diffVer]).size).toBe(5);
  });

  it("handles GEMINI_FALLBACK on primary 429/503, and fails honestly on timeout or unsupported claims", async () => {
    const calls: string[] = [];
    const fallbackOk = await extractWithGemini(
      {
        source_id: "DOC-FB-1",
        document_type: "SUPPLIER_EMAIL",
        supplier_registry: sampleRegistry,
        required_fields: requiredFields,
        document: sampleDoc,
      },
      {
        model: "gemini-3.5-flash-lite",
        fallbackModel: "gemini-2.5-flash",
        maxRetries: 0,
        client: {
          models: {
            generateContent: ({ model }) => {
              calls.push(model);
              if (model === "gemini-3.5-flash-lite") {
                return Promise.reject(new Error("429 rate limit exceeded"));
              }
              return Promise.resolve({ text: validJsonFor("DOC-FB-1") });
            },
          },
        },
      }
    );
    expect(calls).toEqual(["gemini-3.5-flash-lite", "gemini-2.5-flash"]);
    expect(fallbackOk.status).toBe("OK");
    expect(fallbackOk.mode).toBe("GEMINI_FALLBACK");

    const timedOut = await extractWithGemini(
      {
        source_id: "DOC-TO-1",
        document_type: "SUPPLIER_EMAIL",
        supplier_registry: sampleRegistry,
        required_fields: requiredFields,
        document: sampleDoc,
      },
      {
        model: "gemini-3.5-flash-lite",
        timeoutMs: 15,
        maxRetries: 0,
        client: {
          models: {
            generateContent: () =>
              new Promise((resolve) => {
                setTimeout(() => { resolve({ text: validJsonFor("DOC-TO-1") }); }, 200);
              }),
          },
        },
      }
    );
    expect(timedOut.status).toBe("PROVIDER_ERROR");
    expect(timedOut.mode).toBe("UNAVAILABLE");

    // Unsupported supplier claim never cached or accepted
    const unsupported = await extractWithGemini(
      {
        source_id: "DOC-BAD-1",
        document_type: "SUPPLIER_EMAIL",
        supplier_registry: sampleRegistry,
        required_fields: requiredFields,
        document: sampleDoc,
      },
      {
        model: "gemini-3.5-flash-lite",
        maxRetries: 0,
        client: {
          models: {
            generateContent: () =>
              Promise.resolve({
                text: validJsonFor("DOC-BAD-1").replace('"unit_price":650', '"unit_price":99999'),
              }),
          },
        },
      }
    );
    expect(unsupported.status).toBe("VALIDATION_FAILED");

    // Bounded concurrency queue (5 simultaneous calls > cap 3) & retry-after parsing
    let currentInFlight = 0;
    let peakInFlight = 0;
    let firstAttempt = true;
    const queued = await Promise.all(
      Array.from({ length: 5 }, (_, idx) =>
        extractWithGemini(
          {
            source_id: `DOC-Q-${idx}`,
            document_type: "SUPPLIER_EMAIL",
            supplier_registry: sampleRegistry,
            required_fields: requiredFields,
            document: sampleDoc,
          },
          {
            model: "gemini-3.5-flash-lite",
            maxRetries: 1,
            retryDelayMs: 10,
            client: {
              models: {
                generateContent: async () => {
                  currentInFlight += 1;
                  peakInFlight = Math.max(peakInFlight, currentInFlight);
                  try {
                    if (idx === 0 && firstAttempt) {
                      firstAttempt = false;
                      throw new Error("429 retry after 0.1s");
                    }
                    await new Promise((r) => setTimeout(r, 20));
                    return { text: validJsonFor(`DOC-Q-${idx}`) };
                  } finally {
                    currentInFlight -= 1;
                  }
                },
              },
            },
          }
        )
      )
    );
    expect(peakInFlight).toBeLessThanOrEqual(3);
    expect(queued.every((r) => r.status === "OK")).toBe(true);
  });

  it.skipIf(!hasMongo)("caches validated extractions in MongoDB TTL cache, deduplicates 10 concurrent identical requests, and isolates org/expired/invalid entries", async () => {
    clearInMemoryExtractionCache();
    let providerCalls = 0;
    const mockClient = {
      models: {
        generateContent: async ({ contents }: { contents: string }) => {
          providerCalls += 1;
          await new Promise((r) => setTimeout(r, 25));
          const m = contents.match(/"source_id":"([^"]+)"/);
          return { text: validJsonFor(m?.[1] ?? "DOC-CACHE-1") };
        },
      },
    };

    // 10 concurrent identical requests -> only 1 provider call
    const concurrent = await Promise.all(
      Array.from({ length: 10 }, () =>
        extractWithReliableGeminiCache(
          db,
          {
            orgId: "ORG-CACHE-1",
            input: {
              source_id: "DOC-CACHE-1",
              document_type: "SUPPLIER_EMAIL",
              supplier_registry: sampleRegistry,
              required_fields: requiredFields,
              document: sampleDoc,
            },
          },
          { client: mockClient, model: "gemini-3.5-flash-lite" }
        )
      )
    );
    expect(providerCalls).toBe(1);
    expect(concurrent.every((r) => r.validation?.valid === true)).toBe(true);

    // In-memory cache hit (without clearing memory cache -> 0 provider calls)
    const memHit = await extractWithReliableGeminiCache(
      db,
      {
        orgId: "ORG-CACHE-1",
        input: {
          source_id: "DOC-CACHE-MEM",
          document_type: "SUPPLIER_EMAIL",
          supplier_registry: sampleRegistry,
          required_fields: requiredFields,
          document: sampleDoc,
        },
      },
      { client: mockClient, model: "gemini-3.5-flash-lite" }
    );
    expect(providerCalls).toBe(1);
    expect(memHit.extractionMode).toBe("VALIDATED_CACHE");

    // Duplicate request after memory cache clear -> hits MongoDB TTL cache (0 provider calls)
    clearInMemoryExtractionCache();
    const mongoHit = await extractWithReliableGeminiCache(
      db,
      {
        orgId: "ORG-CACHE-1",
        input: {
          source_id: "DOC-CACHE-DUP",
          document_type: "SUPPLIER_EMAIL",
          supplier_registry: sampleRegistry,
          required_fields: requiredFields,
          document: sampleDoc,
        },
      },
      { client: mockClient, model: "gemini-3.5-flash-lite" }
    );
    expect(providerCalls).toBe(1);
    expect(mongoHit.extractionMode).toBe("VALIDATED_CACHE");

    // Different org -> cache miss (providerCalls increments to 2)
    await extractWithReliableGeminiCache(
      db,
      {
        orgId: "ORG-CACHE-2",
        input: {
          source_id: "DOC-CACHE-ORG2",
          document_type: "SUPPLIER_EMAIL",
          supplier_registry: sampleRegistry,
          required_fields: requiredFields,
          document: sampleDoc,
        },
      },
      { client: mockClient, model: "gemini-3.5-flash-lite" }
    );
    expect(providerCalls).toBe(2);

    // Force-expire ORG-CACHE-1 entry -> recomputes via provider (providerCalls increments to 3)
    clearInMemoryExtractionCache();
    await db
      .collection("ai_extraction_cache")
      .updateMany({ orgId: "ORG-CACHE-1" }, { $set: { expiresAt: new Date(Date.now() - 10_000) } });
    const afterExpiry = await extractWithReliableGeminiCache(
      db,
      {
        orgId: "ORG-CACHE-1",
        input: {
          source_id: "DOC-CACHE-EXP",
          document_type: "SUPPLIER_EMAIL",
          supplier_registry: sampleRegistry,
          required_fields: requiredFields,
          document: sampleDoc,
        },
      },
      { client: mockClient, model: "gemini-3.5-flash-lite" }
    );
    expect(providerCalls).toBe(3);
    expect(afterExpiry.extractionMode).toBe("LIVE_GEMINI");

    // Provider failure is never cached and propagates PROVIDER_UNAVAILABLE across concurrent waiters
    clearInMemoryExtractionCache();
    const failDoc = `${sampleDoc} Uncached failure test.`;
    const failClient = {
      models: {
        generateContent: () => Promise.reject(new Error("503 unavailable")),
      },
    };
    const [f1, f2] = await Promise.all([
      extractWithReliableGeminiCache(
        db,
        {
          orgId: "ORG-CACHE-FAIL",
          input: {
            source_id: "DOC-FAIL-1",
            document_type: "SUPPLIER_EMAIL",
            supplier_registry: sampleRegistry,
            required_fields: requiredFields,
            document: failDoc,
          },
        },
        { client: failClient, model: "gemini-3.5-flash-lite", maxRetries: 0 }
      ),
      extractWithReliableGeminiCache(
        db,
        {
          orgId: "ORG-CACHE-FAIL",
          input: {
            source_id: "DOC-FAIL-1",
            document_type: "SUPPLIER_EMAIL",
            supplier_registry: sampleRegistry,
            required_fields: requiredFields,
            document: failDoc,
          },
        },
        { client: failClient, model: "gemini-3.5-flash-lite", maxRetries: 0 }
      ),
    ]);
    expect(f1.extractionMode).toBe("PROVIDER_UNAVAILABLE");
    expect(f2.extractionMode).toBe("PROVIDER_UNAVAILABLE");

    // GEMINI_FALLBACK path cached cleanly via extractWithReliableGeminiCache
    clearInMemoryExtractionCache();
    const fbDoc = `${sampleDoc} Fallback cache test.`;
    const fbRes = await extractWithReliableGeminiCache(
      db,
      {
        orgId: "ORG-CACHE-FB",
        input: {
          source_id: "DOC-FB-CACHE",
          document_type: "SUPPLIER_EMAIL",
          supplier_registry: sampleRegistry,
          required_fields: requiredFields,
          document: fbDoc,
        },
      },
      {
        model: "gemini-3.5-flash-lite",
        fallbackModel: "gemini-2.5-flash",
        maxRetries: 0,
        client: {
          models: {
            generateContent: ({ model }) => {
              if (model === "gemini-3.5-flash-lite") {
                return Promise.reject(new Error("429 quota"));
              }
              return Promise.resolve({
                text: JSON.stringify(
                  extractEvidenceOffline({
                    source_id: "DOC-FB-CACHE",
                    document_type: "SUPPLIER_EMAIL",
                    supplier_registry: sampleRegistry,
                    required_fields: requiredFields,
                    document: fbDoc,
                  })
                ),
              });
            },
          },
        },
      }
    );
    expect(fbRes.extractionMode).toBe("GEMINI_FALLBACK");

    // Controlled 503 + both primary & secondary fail -> PROVIDER_UNAVAILABLE, never cached
    clearInMemoryExtractionCache();
    const bothFailDoc = `${sampleDoc} Dual provider failure test.`;
    const bothFailRes = await extractWithReliableGeminiCache(
      db,
      {
        orgId: "ORG-CACHE-BOTH-FAIL",
        input: {
          source_id: "DOC-BOTH-FAIL",
          document_type: "SUPPLIER_EMAIL",
          supplier_registry: sampleRegistry,
          required_fields: requiredFields,
          document: bothFailDoc,
        },
      },
      {
        model: "gemini-3.5-flash-lite",
        fallbackModel: "gemini-2.5-flash",
        maxRetries: 0,
        client: {
          models: {
            generateContent: () => Promise.reject(new Error("503 service unavailable")),
          },
        },
      }
    );
    expect(bothFailRes.extractionMode).toBe("PROVIDER_UNAVAILABLE");
    expect(bothFailRes.cacheHit).toBe(false);
    const cachedFail = await db
      .collection("ai_extraction_cache")
      .findOne({ orgId: "ORG-CACHE-BOTH-FAIL" });
    expect(cachedFail).toBeNull();
  }, 30_000);
});
