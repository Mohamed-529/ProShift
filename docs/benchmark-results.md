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
Deterministic seeded benchmark (`seed: 20261222`, `1,000` scenarios across 13 regimes, implemented in `tests/strategy-benchmark-1000.test.ts`).

| Strategy | Mean Cost (INR) | Median Cost (INR) | P95 Cost (INR) | Mean Savings vs Delay (INR) | Mean Downtime (h) | Feasible Rate | Wins / Ties |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **ProofShift Safe Bridge** | **₹46,31,926** | **₹41,90,855** | **₹83,85,710** | **₹38,44,231** | **11.27h** | **90.5%** | **917 / 1,000** |
| `EXPEDITE_ALL` | ₹54,24,174 | — | — | — | — | — | 205 / 1,000 |
| `ACCEPT_DELAY` | ₹84,76,156 | — | — | 0 | — | — | 355 / 1,000 |
| `CHEAPEST_QUOTED` | — | — | — | — | — | 0.0% | — |

- **Solver Latency:** `0.3974 ms` median, `0.8156 ms` P95.
