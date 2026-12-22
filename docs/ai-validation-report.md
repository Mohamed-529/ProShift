# AI Validation Report — Phase 1.1

**Scope:** Audit and integration of the Google AI Studio Phase 1 extraction report (`text(20261221-122558).txt`).  
**Important:** The AI Studio report's `40/40` score is **MODEL SELF-EVALUATION**, not independent runtime verification.

## Verification Distinction
| Layer | Status | Details |
| :--- | :--- | :--- |
| Schema validation (`ExtractionOutputSchema`, strict Zod) | **PASS** | 3/3 AI Studio self-eval outputs validated; rejects extra control fields (`approved: true`), invalid supplier IDs, name mismatches, ungrounded excerpts, and unflagged injections. |
| Offline deterministic extractor (`extractEvidenceOffline`) | **PASS** | All 12 `EDGE-01`–`EDGE-12` fixtures executed with rule-based parsing (zero hardcoded fixture IDs, zero expected-answer inputs). |
| Mocked Gemini adapter (`extractWithGemini`) | **PASS** | Verified unconfigured key (`PROVIDER_UNCONFIGURED`), valid JSON, malformed JSON, empty response, thrown 503 error, and schema rejection. |
| **Live Gemini API extraction** | **BLOCKED** | `GEMINI_API_KEY` is absent in this environment. No live API calls were made. |

## Key Audit Findings & Hardening Applied
- `src/ai/schemas.ts`: Converted to strict Zod schema (`additionalProperties: false` equivalent via `.strict()`) with finite non-negative number guards and ISO-4217 currency regex.
- `src/ai/validator.ts`: Enforced caller-supplied registry membership (no unmapped IDs), verbatim `source_excerpt` checks, and mandatory `human_review_required = true` when prompt injection is detected.
- `src/ai/prompts.ts`: Preserved versioned extraction, contradiction, missing-evidence, email-draft, and explanation prompts (`v1.1.0`).
- `src/ai/offline-adapter.ts`: Kept AI Studio test supplier identities separate from production demo fixtures; preserved estimated vs. conditional vs. confirmed distinctions, Tamil/Tanglish handling, and OCR noise guards.

## Known Limitations
- Live Gemini extraction variance across Tamil/Tanglish and noisy OCR PDFs remains unverified until `GEMINI_API_KEY` is supplied.
