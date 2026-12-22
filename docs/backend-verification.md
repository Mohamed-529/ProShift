# Backend Verification Report — Phase 3

## 1. Phase 3A.1–3A.3 Integrity Fixes Verified (`tests/phase-3a-integrity.test.ts`)
- **3A.1 Financial Snapshot Integrity:** `recordHumanApproval()` validates all 9 snapshot fields (`currency`, `procurementCost`, `expeditingCost`, `operationalLoss`, `totalActualLoss`, `revenueExposure`, `arrivalHours`, `downtimeHours`, `shortageUnits`) against server-side `calculateFinancialImpact()`.
- **3A.2 Authoritative Evidence Binding:** `trustedEvidenceRecords` mandatory; rejects omitted records, 96→999 value tampering, expired evidence, and cross-supplier/component/case mismatches.
- **3A.3 Execution Revalidation:** `EXECUTED` requires `currentEvidenceVersions` and revalidates snapshot immutability, supplier eligibility, and evidence freshness.

## 2. Real MongoDB & RBAC Verification (`tests/phase-3d-mongodb-and-rbac.test.ts`)
- Executed against disposable database `proofshift_test_<random>` (dropped & deletion verified in `afterAll`).
- Verified multi-document transactions, indexes, optimistic concurrency (`409 VERSION_CONFLICT`), duplicate `contentHash` deduplication, RBAC least privilege (`ADMIN` blocked from `DECISION_APPROVE`), expired/revoked session rejection, CSRF origin check, rate limiting, and OCR-required PDF routing.

## 3. Real HTTP End-to-End Verification (`tests/phase-3d-http-e2e.test.ts`)
- Executed all 22 workflow steps over HTTP against live `next start` server + disposable `proofshift_e2e_<random>` DB.
- Verified `120h` runway, `18h` deadline, VoI `SUP-C = ₹690,000.00` / `SUP-A = ₹360,000.00`, analyst `403`, manager `APPROVED`, raw email hold, quality-lead verify → `INVALIDATED_REOPENED` (`170h`, `50h` downtime, `2083` shortage, `₹2,500,000.00` downtime cost, `₹5,750,000.00` total loss, `₹31,245,000.00` separate revenue exposure), fresh 2h approval recovery projection (`172h`, `52h`, `₹5,850,000.00`), and full **server restart persistence**.


## Phase 3.6 — Final Backend Correctness & Reliability
- **Pending Contradiction Execution Block**: `src/domain/state-machine.ts` (`assertAuthoritativeEvidence`, `revalidateActiveSnapshotForExecution`) resolves latest non-rejected evidence by `(caseId, componentId, supplierId, field, version, observedAtIso)` and blocks both `APPROVED` and `EXECUTED` with `REVIEW_HOLD_CONTRADICTION` (HTTP 409) when unresolved `CONFLICT` or `UNVERIFIED` evidence exists, plus `POLICY_VERSION_MISMATCH` and superseded `VERIFIED` checks.
- **Atomic Stale Evidence Handling**: `src/backend/services/evidence-service.ts` validates scope, expiration, version, and materiality via `processEvidenceUpdate` before writing `verified` evidence or `updatedSup`, and writes `updateCaseOptimistic`, `saveEvidence`, `upsertSupplier`, `saveSnapshot`, and `appendAuditEvents` atomically inside `withTransactionOrAtomic`.
- **Read-Only API Purity**: `src/backend/services/decision-service.ts` separates pure `computeCaseAnalysis` (used by all `GET` endpoints: `deadline`, `recommendation`, `impact`, `voi`, `dependency-graph`, plus `AUDITOR` reads) from mutating `analyzeCase` (`POST /analyze`).
- **Real Decision Clock**: Live cases (`!isSyntheticAssumption`) use authoritative server time (`new Date().toISOString()`) and derived `diffHoursIso(incidentTimestampIso, serverNow)`, rejecting client timestamp overrides outside test/synthetic modes.
- **Configurable Business Assumptions**: `CreateCaseSchema`, `CaseDocument.policyAssumptions`, and `buildDefaultVoICandidates` use `inventory.requiredQuantityUnits` and configurable response hours, acquisition costs, and probabilities instead of hardcoded `5000` / fixed demo values.
- **Coverage by Module**:
  - `src/domain` + `src/ai`: `83/83` tests, `99.29%` statements/lines, `95.15%` branches (`95.00%` domain, `95.39%` AI), `100%` functions.
  - `src/backend/services/**/*.ts`: `7/7` MongoDB integration tests, `96.63%` statements/lines, `87.04%` branches (`approval-service.ts` `94.28%`, `case-service.ts` `87.50%`, `decision-service.ts` `85.71%`, `evidence-service.ts` `84.94%`), `100%` functions.
- **Production Build & Audit**: `npm run typecheck` (`0` errors), `npm run lint` (`0` errors), `npm run build` (PASS), `npm run demo:core` (PASS), `npm audit --omit=dev` (`0` vulnerabilities).
