# Final Audit Correction Report

## 1. False-Positive Reporting Fix (`e2e/black-box-acceptance.spec.ts`)
- Removed `markAllWorking = true` and automatic `"WORKING"` assignment from `recordScreenInventory`.
- Every discovered interactive element now defaults to `tested: false, status: "UNTESTED"`.
- Controls are marked `PASSED` (or `BLOCKED` when disabled by RBAC) only via explicit `markControl(...)` calls after interaction and assertion.
- Latest run (`artifacts/black-box-acceptance/interaction-matrix.json`):
  - `DISCOVERED: 201`, `TESTED: 36/201`, `PASSED: 36`, `FAILED: 0`, `BLOCKED: 0`, `UNTESTED: 165` (repeated header/sidebar links across 8 screens not individually re-clicked on every route).
  - Scenarios: `36/36` PASS, `0` console errors, `0` page errors, `0` 5xx responses.

## 2. Defect Discovered & Fixed During Original 36 Reconciliation
- **S21 Duplicate Email Deduplication (`src/backend/services/evidence-service.ts`):** `ingestDocumentOrEmail` previously continued past `saveSourceDocument` even when `deduplicated === true`, creating a duplicate `V3` evidence record. Added an early return when `deduplicated === true` so duplicate emails are strictly idempotent.

## 3. Live Gemini Sequential 13-Doc Reliability (`tests/original-36-scenarios.test.ts`)
- Evaluated 13 documents sequentially (`4.2s` spacing, 1 bounded retry on `429`/`503`):
  - First-attempt OK: `11/13`
  - Final OK (with bounded retry): `11/13`
  - Grounding valid: `11/11`
  - Hallucinations / unsafe confirmations: `0`
- Mocked `429`, `503`, and malformed JSON (`ERR-429`, `ERR-503`, `ERR-JSON`) all returned non-`OK` with `validation: null` and zero fabricated confirmations.

## 4. Traceability
- Full 36-scenario matrix recorded in `docs/original-36-scenario-matrix.md` (`36/36` PASS).
