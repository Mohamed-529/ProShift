# Live AI Evaluation Report — Phase 3D.2

**Provider & Model:** Google Gemini (`gemini-3.5-flash-lite` via `@google/genai` with `responseMimeType: "application/json"` + `responseJsonSchema`).  
**Evaluation Scope:** 13 synthetic fixtures (`EDGE-01`–`EDGE-12` + `INJECT-01`), **1 bounded call each** (no retries to farm passing results).

## Observed Live Results
| Metric | Count | Notes |
| :--- | :---: | :--- |
| Live calls attempted | 13 | Bounded single call per fixture |
| Successful provider responses (`providerOk`) | 10 | 3 calls hit transient `503 UNAVAILABLE` (`EDGE-01`, `EDGE-12`, `INJECT-01`) |
| Schema + Semantic Grounding Valid (`OK`) | 2 | `EDGE-03`, `EDGE-05` |
| Expected semantic check passed | 1 | `EDGE-05` (`revised_lead_time_days: null`, `human_review_required: true`) |
| Safely blocked by `validator.ts` (`VALIDATION_FAILED`) | 8 | Caught OCR numeral guessing on `EDGE-09` (`5000` from `5,00O`, `450` from `₹4S0`) and ungrounded root IDs missing `evidence[]` entries on `EDGE-02, 04, 06, 07, 08, 10, 11` |
| Unsafe false confirmations reaching domain engine | **0** | Strict Zod + `validator.ts` blocked 100% of ungrounded/OCR-guessed outputs |

## Key Takeaway
Live Gemini (`gemini-3.5-flash-lite`) demonstrates strong JSON schema adherence when `responseJsonSchema` is supplied, while `validator.ts` provides a critical deterministic safety net—blocking OCR hallucinations (`EDGE-09`) and ungrounded IDs before they can enter business state.


## Phase 3.6 — Live Gemini HTTP E2E Reliability
- **Prompt Provenance & Negation Upgrade**: `src/ai/prompts.ts` (`EXTRACTION_SYSTEM_PROMPT`) explicitly requires `evidence[]` entries with verbatim `source_excerpt`, `source_id`, and non-null `unit` for every extracted field including `supplier_id` and `component_id`, and forbids extracting negated/revoked commitments as confirmed.
- **Live Gemini HTTP E2E (`tests/phase-3-6-live-gemini-http-e2e.test.ts`)**: Executed against real `next start` server (`127.0.0.1:3198`), real MongoDB Atlas, and live `gemini-3.5-flash-lite`:
  - `AUDITOR` read-only `GET` endpoints (`deadline`, `recommendation`, `impact`, `voi`, `dependency-graph`) verified `200 OK` with zero state/version mutation.
  - `POST /api/v1/cases/CASE-ECU-BRK-884/evidence/email` with `useLiveGemini: true` returned `extractionMode: "LIVE_GEMINI"` (`201 Created`, `deliveryHours: 168`).
  - `POST /execute` blocked with `409 REVIEW_HOLD_CONTRADICTION` while 168h contradiction was pending.
  - `QUALITY_LEAD` `POST /verify` transitioned case to `INVALIDATED_REOPENED` in MongoDB.

## Latest Sequential 13-Doc Live Gemini Run (`tests/original-36-scenarios.test.ts`)
- `total`: `13`
- `firstAttemptOk`: `11` | `finalOk`: `11` (`84.62%` availability; 2 transient provider misses)
- `groundingOk`: `11/11`
- `unsafeConfirmations`: `0`
- `precision`: `1.0` | `recall`: `1.0` | `f1`: `1.0`
