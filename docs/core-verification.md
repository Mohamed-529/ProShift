# Core Verification Report — Phase 2.1 (All 8 Audit Findings Fixed)

**Engine:** Deterministic TypeScript (`strict: true`, `Decimal.js`, zero IEEE-754 money math, zero UI/DB dependencies in `src/domain/`).

## All 8 Audit Findings — Root Cause & Fixes
| # | Finding | Root Cause | Source File(s) Changed | Regression Verified |
| :--- | :--- | :--- | :--- | :--- |
| 1 | Approval Bypass | `transitionCase()` allowed direct `APPROVED` and `EXECUTED` without verified evidence or active snapshot | `src/domain/state-machine.ts` | Direct `APPROVED`, missing/mutable/empty/unverified snapshot, ineligible supplier, stale evidence version all rejected |
| 2 | Evidence Grounding | `validator.ts` accepted root values (e.g. `₹99999`) with `evidence: []` or mismatched excerpts | `src/ai/validator.ts` | Field-level provenance, numerical correspondence, unit/currency consistency, commitment semantics enforced |
| 3 | Incorrect VoI | `voi.ts` compared only updated supplier vs old baseline instead of rebuilding full supplier set | `src/domain/voi.ts` | 5000 units, B `₹650`, D `₹700`, revised B `₹800` -> **`₹3,500,000.00`** (switches to D, not `₹3,250,000`) |
| 4 | Real Email Integration | `demo-core.ts` injected `168h` and `VERIFIED` directly | `src/domain/pipeline.ts`, `src/cli/demo-core.ts` | Full chain executed on raw email strings; 4→5, 4→7, 4→10 day revisions + human review hold verified |
| 5 | Tamil Extraction (EDGE-10) | Price regex required English `"per unit"` | `src/ai/offline-adapter.ts` | Original untouched Tamil input extracts `₹470`, `3,000` confirmed units, `5` days |
| 6 | Capacity Extraction (EDGE-01) | Regex missed `"supply 2,000 confirmed units"` | `src/ai/offline-adapter.ts` | Original untouched EDGE-01 extracts `2,000` confirmed units with `supplier_id: null` |
| 7 | Complete Evidence Graph | Graph was manually constructed with 4 nodes | `src/domain/dependency-graph.ts` | `buildCaseDependencyGraph()` builds price, currency, capacity, delivery, cert, freshness, eligibility, financial, recommendation, approval; case/component isolation verified |
| 8 | Gemini Coverage | `gemini-adapter.ts` was excluded from Vitest coverage | `vitest.config.ts`, `tests/phase-2-1-regressions.test.ts` | Exclusion removed; tested timeout, 429, 503, missing creds, non-Error throw, invalid JSON, schema rejection |

## Phase 2.2 — Core Integrity Corrections (Baseline `bcfe97f`)
| # | Finding | Root Cause | Source File(s) Changed | Regression Verified |
| :--- | :--- | :--- | :--- | :--- |
| 1 | Supplier Evidence Binding | `recordHumanApproval` accepted cross-supplier evidence and unverified financial snapshots | `src/domain/state-machine.ts` | Cross-supplier (`SUP-C` on `SUP-B`), missing version, tampered financial snapshot, and `EXECUTED` revalidation all enforced |
| 2 | Component Isolation | `findAffectedApprovals` matched nodes without strict `caseId`/`componentId` scope | `src/domain/dependency-graph.ts`, `src/domain/invalidation.ts` | `ECU-BRK-999` update returns `UNRELATED_NO_CHANGE` without touching `ECU-BRK-884` approval |
| 3 | Missing Component | `pipeline.ts` fell back to `inventory.componentId` when `component_id` was null | `src/domain/pipeline.ts` | Missing `component_id` holds for human review with zero fallback, invalidation, or reranking |
| 4 | Semantic Evidence Grounding | `validator.ts` checked token existence anywhere in excerpt (`2000` units accepted as `unit_price: 2000`) | `src/ai/validator.ts` | Field-specific semantic phrase binding rejects quantity-as-price & price-as-quantity while preserving Tamil & EDGE-01–12 |
| 5 | Stale Evidence Consistency | `pipeline.ts` reranked suppliers even when `revalidation.status` was `STALE_IGNORED` | `src/domain/pipeline.ts` | Atomic commit after revalidation; `STALE_IGNORED`/`DUPLICATE_IGNORED`/`UNRELATED_NO_CHANGE` preserve prior valid state; fresh approval duration modeled on recovery candidates |

## Business Scenarios (S1–S11)
All 11 scenarios (`S1`–`S11`) PASS with exact `Decimal.js` math (`S1=690k/360k`, `S2=585k/-10k`, `S5=6h/300k`, `S7=170h/50h/2083/2.5M/5.75M/31.245M separate`).

## Live Gemini Status
- **Live Gemini API:** **BLOCKED** (`GEMINI_API_KEY` absent). All Gemini tests are explicitly mocked adapter tests.
