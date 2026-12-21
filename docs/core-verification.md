# Core Verification Report — Phase 2

**Engine:** Deterministic TypeScript (`strict: true`, `Decimal.js`, zero IEEE-754 money math, zero UI/DB/AI dependencies in `src/domain/`).

## Executed Quality Gates
- **TypeScript (`npm run typecheck`):** `0` errors
- **ESLint (`npm run lint`, `strictTypeChecked`):** `0` errors, `0` warnings
- **Vitest (`npm run test:coverage`):** `54/54` tests passing across 5 files (unit, integration, `fast-check` property-based, boundary, security, S1–S11 regression)
- **Domain Branch Coverage:** `95.68%` (`99.68%` lines, `100%` functions); `src/ai/` `93.70%` branches (`100%` lines, `100%` functions)
- **CLI Demo (`npm run demo:core`):** Executed cleanly on real domain engine

## Scenario Verification (S1–S11)
| Scenario | Verified Outcome | Status |
| :--- | :--- | :--- |
| S1 | SUP-C Net VoI = `₹690,000.00`, SUP-A Net VoI = `₹360,000.00`, `REQUEST_EVIDENCE` | PASS |
| S2 | SUP-A Net VoI = `₹585,000.00`, SUP-C Net VoI = `-₹10,000.00`, top = `SUP-A` | PASS |
| S3 | Non-positive Net VoI triggers `ACT_ON_BASELINE` (`SUP-B`) | PASS |
| S4 | No feasible fallback triggers `ESCALATE` / `NO_FEASIBLE_FALLBACK` | PASS |
| S5 | Late order at `t=28h` -> `126h` arrival, `6h` downtime, `₹300,000.00` downtime cost | PASS |
| S6 | `SUP-B` approval produces frozen immutable snapshot | PASS |
| S7 | `SUP-B` 4d->7d at `t=2h` -> `170h` arrival, `50h` downtime, `2,083` shortage units, `₹2,500,000.00` downtime cost, `₹5,750,000.00` actual loss, `₹31,245,000.00` separate revenue exposure | PASS |
| S8 | Unexecuted approval transitions to `INVALIDATED_REOPENED` and marks broken dependencies | PASS |
| S9 | Duplicate idempotency key is a no-op with `0` extra audit rows | PASS |
| S10 | Unrelated update (`SUP-X.other`) preserves approval intact | PASS |
| S11 | Executed agreement escalates (`ESCALATED`) without silent revert | PASS |

## Security & Dependency Notes
- Negative tests verified: AI/SYSTEM/unauthenticated/wrong-role approval attempts blocked, invalid transitions rejected, stale versions blocked, stale evidence rejected, unexpected `approved: true` schema field rejected.
- `npm audit --omit=dev` flagged **1 high-severity advisory** in `zod < 4.6.6` (`GHSA-mrhx-c7xc-m3w5`, breaking upgrade to `zod@4.6.7`). No unsafe `--force` upgrade performed; evaluate upgrade cleanly before Phase 3.
- Persistence & real user authentication are **not implemented yet** (Phase 3 scope).
