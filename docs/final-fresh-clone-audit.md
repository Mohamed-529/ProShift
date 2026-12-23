# ProofShift — Final Fresh-Clone Independent Verification Audit

## 1. Reproducible Clean-Clone Setup
- **Candidate Commit Verified:** `6fe3d20863a4945df0422612665bbcb52b43240b` (`git clone --no-local` into isolated temp directory `proofshift-fresh-verify` with zero `node_modules`, `.next`, `artifacts/`, `data/`, `.venv-ml/`, or `.env.local` copied).
- **Tracked ML Fixtures (`tests/fixtures/ml/`):**
  - `tests/fixtures/ml/golden-fixtures.json` (25 sanitized unseen held-out DataCo V5 fixtures, no PII)
  - `tests/fixtures/ml/training-metadata.json` (dataset SHA-256, partition boundaries, purged counts, test metrics, Python timing)
- **Tracked Model Artifact:** `src/domain/models/delivery-risk-weights.json` (`12,116` bytes, `HISTORICAL_RATE_BASELINE` + Platt scaling, `trainedOnRealData: true`).

## 2. Clean-Clone Build & Static Gates (`6fe3d20863a4945df0422612665bbcb52b43240b`)
- `npm ci`: PASS (`313` packages)
- `npm run typecheck` (`tsc --noEmit`): PASS (`0` errors)
- `npm run lint` (`eslint src tests`): PASS (`0` errors, `0` warnings)
- `npm run demo:core`: PASS
- `npm audit --omit=dev`: PASS (`0` vulnerabilities)
- `npm run build` (`next build --webpack`): PASS

## 3. Clean-Clone Automated Tests & Coverage
- **Domain & AI Coverage (`22/22` files, `129/129` tests):** `99.49%` statements/lines, `95.26%` branches (`ai`: `95.39%`), `100%` functions (`tests/delivery-risk-ml.test.ts` `3/3`, `tests/monte-carlo-sensitivity.test.ts` `5/5`, `tests/strategy-benchmark-1000.test.ts` `1/1`).
- **Backend Service Coverage (`10/10` files, `38/38` tests):** `97.69%` statements/lines, `90.48%` branches, `97.14%` functions.
- **Monte Carlo Independent Reference Verification (`tests/monte-carlo-sensitivity.test.ts`):** Verified all 4 strategies (`ACCEPT_DELAY`, `EXPEDITE_ALL`, `MINIMUM_SAFE_BRIDGE`, `CUSTOM_QUANTITY`) against an independent evaluator across `1,000` seeded runs (`expectedCostInr`, `p50CostInr`, `p95CostInr`, `cvar95CostInr`, `stockoutProbability`, `noStockoutProbability`, `onTimeDeliveryProbability`, `feasibleRate`) plus negative equivalence test on `96h/110h/120h`.

## 4. Clean-Clone Ordinary Playwright E2E (`6/6` Specs PASS, `ERP_SANDBOX_ENABLED=false`)
- `e2e/black-box-acceptance.spec.ts`: `8/8` screens, `5/5` pillars, `110/110` unique controls (`109` passed, `1` idle/RBAC blocked, `0` untested), `36/36` scenarios, `0` console/page/5xx errors, individual/combined fragility perturbations (`+12h`, `-20%`, `+₹200`, `+10%`, `+2h`, `3,709u`), Monte Carlo 4-strategy table + repeatability + sensitivity, ML advisory + `UNSUITABLE` guard.
- `e2e/guided-journey.spec.ts`: `7/7` stages + `150` warm transitions (`169ms` median, `233ms` p95, `245ms` max, `0` API calls).
- `e2e/homepage-kit.spec.ts`, `e2e/original-36-browser.spec.ts`, `e2e/experience-and-acceptance.spec.ts` (`NAV_50_METRICS: median=331ms p95=467ms apiCalls=0`), `e2e/proofshift-browser.spec.ts`: ALL PASS.

## 5. Honest `9,435`-Order Distinct ML Holdout Benchmark (`scripts/benchmark-ml-holdout.ts`)
- **Dataset:** `data/DataCoSupplyChainDataset.csv` (`SHA-256: fa6d022ed437155e1a2f0378710602848703c8a7f203f7ff5d77805bf8480aa6`), `9,435` distinct held-out orders.
- **Cross-Runtime Parity:** `maxPythonTsAbsDiff = 1e-8` (`<= 1e-6`, PASS across all `9,435` orders).
- **Hardware & Runtimes:** `Intel(R) Core(TM) i5-10310U CPU @ 1.70GHz`, `win32`, `Node v24.24.0`, `Python 3.14.5`, `2` warmup + `15` timed runs.
- **Measured Latency:** TypeScript `10.2098ms` batch median (`17.4931ms` P95, `0.001082ms`/order); Python `51.5421ms` batch median (`54.8169ms` P95, `0.005463ms`/order).

## 6. Genuine Limitations
- Full `9,435`-order holdout parity/timing (`scripts/benchmark-ml-holdout.ts`) requires `data/DataCoSupplyChainDataset.csv` + Python training; fresh-clone regression (`tests/delivery-risk-ml.test.ts`) uses the 25 tracked sanitized golden fixtures + metadata under `tests/fixtures/ml/`.
- Manual Vercel deployment remains `DEFERRED` (Git push to `main` may trigger automatic Vercel Git-integrated preview/production builds if configured on Vercel).
