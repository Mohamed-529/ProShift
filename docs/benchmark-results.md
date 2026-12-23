# ProofShift — Honest Benchmark Comparison

## 1. Controlled Baseline Scenario (`src/lib/benchmark-proof.json`)
Scenario: Chennai Brake ECU (`ECU-BRK-884`, `5,000` units, `172h` revised arrival, `100h` emergency arrival, `4h` safety buffer, `₹650/u` base, `+₹100/u` expedite premium, `₹50,000/h` downtime cost).

| Strategy | Total Operational Cost | Downtime | Status | Notes |
| :--- | ---: | ---: | :--- | :--- |
| Cheapest quoted heuristic (`SUP-C`) | ₹22,50,000 | Unverified | `BLOCKED` | Capacity unconfirmed (`₹450/u` indicative); cannot guarantee delivery |
| Accept delay (`SUP-B` standard) | ₹58,50,000 | 52h | `ELIGIBLE_HIGH_LOSS` | `₹32,50,000` purchase + `₹26,00,000` downtime |
| Expedite all (`SUP-B` 5,000 units) | ₹37,50,000 | 0h | `OVER_EXPEDITED` | `₹32,50,000` purchase + `₹5,00,000` freight |
| **ProofShift Safe Bridge (2,334 + 2,666)** | **₹34,83,400** | **0h** | **`RECOMMENDED`** | Saves `₹23,66,600` vs delay; `₹2,66,600` vs expedite all; `53.32%` qty reduction |

## 2. Fair 1,000-Scenario Multi-Regime Benchmark (`artifacts/strategy-benchmark.json`)
Deterministic seeded benchmark (`seed: 20261222`, `1,000` scenarios across 13 regimes, `tests/strategy-benchmark-1000.test.ts`), evaluated with an independent `Decimal.js` reference evaluator where `CHEAPEST_QUOTED` models stochastic certificate validity & capacity constraints and can legitimately win when optimal. Only feasible plans participate in ranking (`strictWins + ties + losses + infeasible = 1,000`; `noFeasiblePlanScenarios = 84`).

| Strategy | Feasible | Strict Wins (Sole) | Ties | Losses | Infeasible | Mean Cost (Feasible) | Mean Regret (INR) | Mean Downtime |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **ProofShift Safe Bridge** | **908** | **537 (0)** | **220** | **151** | **92** | **₹42,78,218** | **₹1,30,188** | **15.70h** |
| `CHEAPEST_QUOTED` | 373 | 89 (8) | 0 | 284 | 627 | ₹92,81,281 | ₹49,33,370 | 114.25h |
| `ACCEPT_DELAY` | 908 | 70 (0) | 106 | 732 | 92 | ₹85,07,516 | ₹43,59,486 | 95.35h |
| `EXPEDITE_ALL` | 828 | 0 (0) | 114 | 714 | 172 | ₹51,17,641 | ₹10,11,858 | 4.76h |

- **Paired Savings (Shared Feasible Subsets):** `PROOFSHIFT_SAFE_BRIDGE` vs `ACCEPT_DELAY` mean `₹42,29,298` (median `₹37,42,207`, 95% bootstrap CI `[₹39,35,058, ₹45,21,550]`); vs `EXPEDITE_ALL` mean `₹8,69,126` (95% CI `[₹7,73,799, ₹9,66,867]`).
- **Solver Latency:** `0.1382 ms` median, `0.4373 ms` P95.
- **Losing Examples (Feasible & Non-Optimal):** `PROOFSHIFT_SAFE_BRIDGE` lost on `SCN-0002` (`NORMAL_NO_DELAY`, `₹34,22,250` vs `CHEAPEST_QUOTED` `₹32,11,650`) and `SCN-0004` (`NORMAL_NO_DELAY`, `₹42,16,550` vs `₹39,57,070`).
