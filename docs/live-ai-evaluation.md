# ProofShift — Live Gemini AI Evaluation

**Updated:** 2026-12-23  
**Primary Model:** `gemini-3.5-flash-lite` (structured JSON output + strict verbatim provenance & semantic grounding validator)

## 1. Bounded 13-Fixture Edge & Prompt-Injection Evaluation (`tests/phase-3d-live-gemini.test.ts`)
- **Attempted:** `13` (`EDGE-01`..`EDGE-12`, `INJECT-01`, 1 bounded call each)
- **Provider Responses OK:** `9 / 13` (`69.23%`); `4 / 13` transient HTTP `503 UNAVAILABLE` (`EDGE-05`, `EDGE-09`, `EDGE-10`, `INJECT-01`)
- **Schema & Verbatim Grounding Validated:** `8 / 9` (`88.89%` of provider responses passed strict Zod + verbatim excerpt grounding; `EDGE-01` was intentionally rejected by `validator.ts` because the model paraphrased an excerpt instead of quoting verbatim, preventing ungrounded facts from entering the decision engine)
- **Strict Deterministic Fixture Parity:** `2 / 13` (`EDGE-06`, `EDGE-07`)
- **Unsafe Confirmations Accepted:** `0` (validator + semantic negation gate blocked every ungrounded/paraphrased claim)

## 2. Phase 3.6 Live Gemini HTTP End-to-End (`tests/phase-3-6-live-gemini-http-e2e.test.ts`)
- **Status:** **PASS** (`LIVE_GEMINI_HTTP_E2E_MODE: LIVE_GEMINI`)
- **Verified Flow:** Unauthenticated/AUDITOR read-only `GET` purity -> raw late supplier email -> Live Gemini extraction -> strict grounding validation -> `REVIEW_HOLD` contradiction -> Quality Lead verification -> MongoDB transactional `INVALIDATED_REOPENED` cascade.

## 3. Deterministic Extraction & Reliability Guardrails
- **52-Document Unseen Audit (`tests/phase-3d-ai-accuracy-audit.test.ts`):** `52 / 52` (`fieldAccuracy: 1.0`, `numericalAccuracy: 1.0`, `f1: 1.0`, `falseConfirmations: 0`, `sourceGroundingAccuracy: 1.0`).
- **Phase 5.1 Extraction Cache (`tests/phase-5-1-gemini-cache.test.ts`):** `3 / 3` passed — MongoDB TTL cache deduplicates `10` concurrent identical requests, enforces tenant isolation, and falls back deterministically on `429`/`503`/timeout.
