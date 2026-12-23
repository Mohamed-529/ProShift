# ProofShift — IMP-1 through IMP-4 + 10,000-Run Monte Carlo Verification

## Summary Status
- **IMP-1 (Practitioner Validation + UI Presets + PPAP Badge):** `PASS` — Primary sources verified in `docs/practitioner-validation.md` (with `18h` vs `14h` cutoff semantics and maritime vs automotive scope clarified); simulation-only hourly downtime presets and PPAP/quality governance badge mounted in `src/components/impact/RescuePlannerSection.tsx`.
- **IMP-2 (Fair 1,000-Scenario Multi-Regime Benchmark):** `PASS` — `tests/strategy-benchmark-1000.test.ts` (`1/1` passed, `seed: 20261222`, `1,000` scenarios across 13 regimes, independent `Decimal.js` reference evaluator). `PROOFSHIFT_SAFE_BRIDGE`: `537` strict wins, `220` ties, `151` losses, `92` infeasible (`noFeasiblePlanScenarios: 84`), `₹42,78,218` feasible mean cost, `₹42,29,298` paired mean savings vs delay, `0.1382ms` median / `0.4373ms` P95 solver latency (`artifacts/strategy-benchmark.json`). `CHEAPEST_QUOTED`: `89` strict wins (`8` sole), `0` ties, `284` losses, `627` infeasible.
- **IMP-3 (Decision Fragility Simulator):** `PASS` — `src/domain/fragility.ts`, `src/backend/services/fragility-service.ts`, `POST /api/v1/cases/[id]/fragility`, `DecisionFragilityDrawer.tsx`; `tests/imp-3-decision-fragility.test.ts` (`5/5` passed, `100%` service branches, zero DB mutation).
- **IMP-4 (Historical ML Training on DataCo V5):** `PASS` — Trained on `62,897` eligible orders from `data/DataCoSupplyChainDataset.csv` (`180,519` raw rows); `HISTORICAL_RATE_BASELINE` selected on validation (`Brier 0.189187`, `Test ROC-AUC 0.746976`, `PR-AUC 0.602734`, `Brier 0.188093`, `ECE 0.00567`); `25/25` Python/TS golden parity `<= 1e-6` (`tests/delivery-risk-ml.test.ts` `2/2`); optional advisory panel mounted in `RescuePlannerSection.tsx`.
- **10,000-Run Monte Carlo Sensitivity Engine:** `PASS` — Separate `onTimeDeliveryProbability`, `noStockoutProbability`, and `stockoutProbability` (`noStockout + stockout = 1`), Web Worker `runIdRef` stale-response guard, `tests/monte-carlo-sensitivity.test.ts` (`4/4` passed).

## Coverage & Verification Gates
- **Static & Security:** `typecheck` (`0` errors), `lint` (`0` errors/warnings), `next build --webpack` (PASS), `npm run demo:core` (PASS), `npm audit --omit=dev` (`0` vulnerabilities).
- **Domain & AI Coverage (`22/22` files, `127/127` tests):** `99.49%` stmts/lines, `95.26%` branches (`ai`: `95.39%`), `100%` functions.
- **Backend Services Coverage (`npm run test:backend:coverage`, `10/10` files, `38/38` tests):** `97.69%` stmts/lines, `90.29%` branches, `97.14%` functions.
- **Ordinary Playwright E2E (`6/6` specs PASS with `ERP_SANDBOX_ENABLED=false`):**
  - `e2e/black-box-acceptance.spec.ts`: `8/8` screens, `5/5` pillars, `110/110` unique controls (`109` passed, `1` RBAC blocked, `0` untested), `36/36` scenarios, `0` console/page/5xx errors.
  - `e2e/guided-journey.spec.ts`: `7/7` stages + `150` warm transitions (`177ms` median, `241ms` p95, `0` API calls).
  - `e2e/homepage-kit.spec.ts`, `e2e/original-36-browser.spec.ts`, `e2e/experience-and-acceptance.spec.ts`, `e2e/proofshift-browser.spec.ts`: all passed.
- **Dedicated Live Emergency Split Webhook (`e2e/phase-5-1-webhook-live.spec.ts`, `RUN_LIVE_WEBHOOK_E2E=1`):** `PASS` — `2,334` emergency / `2,666` balance / `₹3483400.00`, `EXTERNAL_SANDBOX`, HTTP `200`, `614ms`, `hmacVerified: true`, `deduplicated: true` (`1` external delivery), `ANALYST` `403`.
- **Deployment:** `DEFERRED` (no manual Vercel deployment performed).
