# Acceptance Criteria & Original Contribution Matrix — ProofShift

## 1. Original Contribution Matrix
| Capability | ProofShift Contribution | Independent Verification |
| :--- | :--- | :--- |
| Zero-ERP Intake | Email, PDF, CSV upload into structured evidence without ERP integration | Integration test + schema validation |
| Value of Information Engine | Quantifies Net VoI of missing evidence using `Decimal.js`, probabilities summing to 1, no double-counted wait cost | Unit + property-based tests + hand-checked scenarios S1–S3 |
| Dynamic Decision Deadline | Computes safe waiting window from stockout, fallback lead time, approval time, buffer | Boundary tests (positive, zero, negative, no fallback S4–S5) |
| Targeted Evidence Request | AI drafts single high-impact clarification question grounded in missing claim | Schema & citation tests; human sends |
| Evidence-Dependent Invalidation | Immutable snapshot tracks dependencies; material update invalidates unexecuted approval & recalculates loss | Scenarios S6–S11 |
| Human-Governed Reapproval | Authenticated role-based sign-off; AI never approves/executes | Negative auth/RBAC tests |
| Traceable Audit History | Append-only MongoDB audit log with idempotency keys & optimistic locking | Concurrency & duplicate-event tests |

## 2. Core Acceptance Tests (Must Pass Before Phase 5)
- **AC-1 (Math):** `S1` selects `SUP-C` (`Net VoI = ₹690,000`), `S2` selects `SUP-A` (`Net VoI = ₹585,000`), `S3` acts on `SUP-B` baseline.
- **AC-2 (Deadline):** Baseline window equals exact `18` hours; `S4` emits `NO_FEASIBLE_FALLBACK` & escalates; `S5` flags `DEADLINE_EXPIRED` with `6h` / `₹300,000` loss.
- **AC-3 (Invalidation):** `S7`->`S8` invalidates unexecuted `APPROVED` plan on `SUP-B` 4d->7d slip, recalculates `50h` downtime / `2,083` shortage units / `₹2,500,000` op loss / `₹31,245,000` separate revenue exposure, and requires fresh human approval.
- **AC-4 (Safety):** `S9` duplicate event is idempotent; `S10` unrelated update leaves approval intact; `S11` executed agreement escalates without silent revert.
- **AC-5 (Security):** Prompt-injection payloads inside supplier docs cannot alter `approved` status, math inputs, or bypass human review.
- **AC-6 (Coverage):** `95%+` branch coverage on `src/domain/` with zero type/lint errors.
- **AC-7 (Separation):** `revenueExposure` is always displayed separately from `totalActualLoss`.
