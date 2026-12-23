# ProofShift — 10,000-Run Monte Carlo Sensitivity Simulation

## 1. Purpose & Non-Claims
- Evaluates decision resilience across `10,000` Common Random Number (`mulberry32`) futures with **zero hindsight leakage** (decisions `0`, `orderQuantity`, `minimumSafeBridgeUnits`, `customExpediteUnits` are fixed before sampling).
- Labeled **"User-Adjustable Stress Assumptions — Illustrative Sensitivity Simulation"**. Global maritime figures cannot establish Chennai regional supplier risk; all parameters are user-adjustable.

## 2. Sampling Equations (`src/domain/monte-carlo.ts`)
- **Two-part delay:** Bernoulli `u < lateProbability` (`0.374` illustrative anchor from *Sea-Intelligence Issue 179, June 2026*: `62.6%` global schedule reliability, `5.31d` conditional mean late-vessel delay) × Lognormal severity (`sigma^2 = ln(1 + CV^2)`, `mu = ln(mean) - sigma^2 / 2`, `CV ∈ {0.3, 0.5, 0.8}`), plus optional Cape rerouting shock (`+20..28d`).
- **Correlated burn & freight:** Gaussian rank correlation `rho ∈ {0.0, 0.35, 0.70}` across delay, daily consumption (`consumptionCv`), and `SCFI` freight multipliers (`1.0x / 1.38x / 2.27x`).
- **Metrics:** Expected Cost, P50, P95, CVaR 95%, 95% CI half-width, Stockout/On-Time/Buffer-Violation probabilities, feasible rate, and `1,000 / 5,000 / 10,000` convergence diagnostics.
