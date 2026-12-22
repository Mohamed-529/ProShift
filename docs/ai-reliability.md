# ProofShift — Gemini Reliability & Extraction Cache

## Overview
`src/ai/gemini-adapter.ts` and `src/backend/services/extraction-cache-service.ts` provide bounded, tenant-isolated reliability without compromising provenance or human-review guarantees.

## Controls Implemented
- **Tenant-Scoped SHA-256 Cache Key:** Covers `orgId`, normalized document text, sorted supplier registry, sorted required fields, `model`, `schemaVersion` (`1.0.0`), and `extractorVersion` (`PROMPT_VERSION`).
- **MongoDB TTL Cache + In-Memory Acceleration:** `ai_extraction_cache` stores only successfully validated `ExtractionOutput` records with a hard `<= 1 hour` TTL (`expireAfterSeconds: 0` index), accelerated by a bounded 200-entry in-memory cache.
- **Zero Trust Transfer:** Cached extraction results never carry over verification status, approval status, or authorization. Every cache hit re-runs `validateExtractionOutput` against the current `source_id`, `supplier_registry`, and document text.
- **Concurrent Deduplication & Bounded Concurrency:** `inFlightRequests` coalesces identical concurrent requests; `withBoundedConcurrency` caps active Gemini API calls at `3` with jittered exponential backoff and `retry-after` parsing.
- **Optional Secondary Model (`GEMINI_FALLBACK_MODEL`):** Tried only on transient/provider errors when configured; never masks `VALIDATION_FAILED`.
- **Honest Mode Labels:** `LIVE_GEMINI`, `GEMINI_FALLBACK`, `VALIDATED_CACHE`, `OFFLINE_DETERMINISTIC`, `HUMAN_REVIEW_REQUIRED`, `PROVIDER_UNAVAILABLE`.
