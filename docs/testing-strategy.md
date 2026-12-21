# Testing Strategy — ProofShift

## 1. Test-Driven Development (TDD) Workflow
For every core business module:
1. Write failing test(s) capturing invariants, edge cases, and expected errors.
2. Run test suite and confirm failure for the right reason.
3. Implement minimal clean code to satisfy the tests.
4. Refactor while keeping tests green.
5. Verify branch coverage and add missing boundary tests.

## 2. Testing Pyramid
- **Unit Tests (Primary — target 95%+ branch coverage on `domain/`):**
  - VoI ranking math, tie-breaking, missing data, zero/negative delta cases.
  - Decision deadline calculation (inventory coverage, backup lead time, safety buffer, already-expired negative deadline).
  - Currency arithmetic using integer minor units (no `0.1 + 0.2` drift).
  - State machine allowed & forbidden transitions.
  - Dependency graph invalidation (unexecuted vs. executed approvals, cascading updates, idempotent re-ingestion).
- **Property-Based / Boundary Tests:**
  - Use `fast-check` (recommended devDependency for Phase 1) or deterministic randomized fuzz loops to assert invariants across wide numeric ranges (`0`, max safe values, equal lead times, zero inventory, `p = 0` and `p = 1`).
- **Integration Tests:**
  - End-to-end service pipeline: raw intake -> structured parse -> VoI + deadline -> approval -> revised contradictory email -> auto-reopen -> recalculation -> audit replay.
  - AI adapter tests with mocked provider responses: valid output, malformed JSON, hallucinated extra fields, timeout/500 failure, prompt-injection text.
- **E2E / Browser Tests (Phase 3–4):**
  - Playwright or `browser` subagent verifying the full user flow in the live UI: upload/load scenario -> inspect "Ask This First" -> check deadline clock -> approve -> simulate revised email -> verify invalidated state & fresh re-approval.
- **Regression Suite:**
  - Every discovered bug must receive a permanent failing-then-passing regression test before closing.

## 3. Recommended Local Tooling (Install Only in Phase 1 — Not Yet Installed)
- Test runner & coverage: `vitest` + `@vitest/coverage-v8`
- Property-based testing: `fast-check`
- Static typing & lint: `typescript`, `eslint`, `@typescript-eslint/*`
- Runtime schema validation: `zod`
- Decimal-safe currency (if fractional units exceed safe integer minor units): `decimal.js`
- E2E browser testing (Phase 3+): `@playwright/test` + `@axe-core/playwright` (or Antigravity `browser` subagent)
