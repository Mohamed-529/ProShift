# Engineering Standards — ProofShift

## 1. Clean Architecture
Separate responsibilities cleanly into independent layers:
- **`domain/` (Pure TypeScript, zero I/O):** Types, invariants, state machine transitions, decimal-safe currency math, VoI calculation, decision deadline engine, evidence dependency graph, approval invalidation rules.
- **`services/` (Orchestration):** Coordinates domain engine with storage and external AI adapters via explicit interfaces.
- **`adapters/` (I/O Boundaries):** AI provider client (structured output + validation + retry/fallback), file parsers (PDF/CSV/email), persistence store.
- **`ui/` (Presentation — Phase 3+):** Renders state and dispatches typed user actions; contains zero business math.

## 2. SOLID & Maintainability
- Single Responsibility per module (`voi.ts`, `deadline.ts`, `invalidation.ts`, `state-machine.ts`).
- Depend on interfaces for AI extraction and persistence so unit tests run deterministically offline.
- Extract shared helpers instead of duplicating validation or currency math.

## 3. Strict Type Safety
- Enable TypeScript `strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true`.
- Zero `any` in production code. Use `unknown` + runtime schema validation (e.g., `zod`) at all external boundaries (file uploads, API bodies, AI responses).
- Use discriminated unions for recovery workflow states and evidence statuses.

## 4. Mathematical & Currency Precision
- Perform currency math using **`Decimal.js`** (decimal-safe arithmetic, half-up rounding to 2 decimal places) or integer minor units — never raw IEEE 754 floating point for money.
- Validate probabilities strictly within `[0, 1]` and ensure non-negative quantities, lead times, and unit prices.
- Document every assumption explicitly in returned calculation payloads (`assumptions[]`, `sourceEvidenceIds[]`).
- Return explicit `insufficient_evidence` or `infeasible` results when data is missing rather than fabricating numbers.

## 5. Core Business Logic Guarantees
- **State Machine:** Explicit allowed transitions only (e.g., `DRAFT -> INVESTIGATING -> AWAITING_EVIDENCE -> PENDING_APPROVAL -> APPROVED -> INVALIDATED -> EXECUTED`).
- **Evidence Dependency Graph:** Every approval persists the exact evidence IDs and hashes/versions it relied on.
- **Approval Invalidation:** New contradictory evidence affecting any dependency node revokes **unexecuted** approvals atomically and recalculates production impact. Already-`EXECUTED` agreements escalate to `HUMAN_REVIEW_REQUIRED` rather than silently reverting.
- **Idempotency & Concurrency:** Processing the same email/document twice must not duplicate audit records or corrupt state; guard state mutations with version checks (`expectedVersion`).
- **Immutable Audit Log:** Append-only entries capturing timestamp, actor, action, prior state, next state, evidence IDs, and rationale.

## 6. AI Engineering Standards
- All AI extraction calls must enforce strict JSON schema output validated by runtime parser before entering domain state.
- Every extracted claim must carry a verbatim source snippet/citation; missing fields remain `null` (never guessed).
- Implement explicit provider timeout, retry cap, and graceful degraded mode when an AI provider fails or is unconfigured.
- Keep human-in-the-loop sign-off mandatory before any approval or outbound supplier email send.

## 7. Performance & Resource Hygiene
- Keep domain calculations `O(n log n)` or better for supplier/evidence sets.
- Enforce upload size/type limits and avoid unbounded in-memory buffering.
- Avoid redundant AI calls by caching/deduplicating identical document hashes.

## 8. Attribution & Originality
- All ProofShift domain logic, UI, and tests must be written cleanly from scratch.
- Credit MIT-licensed dependencies and architectural inspiration accurately in `README.md`.
