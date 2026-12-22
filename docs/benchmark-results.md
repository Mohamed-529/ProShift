# ProofShift — Honest Benchmark Comparison

Reference data: `src/lib/benchmark-proof.json`  
Scenario: Chennai Brake ECU (`ECU-BRK-884`, `5,000` units, `172h` revised arrival, `100h` emergency arrival, `4h` safety buffer, `₹650/u` base, `+₹100/u` expedite premium, `₹50,000/h` downtime cost).

| Strategy | Total Operational Cost | Downtime | Status | Notes |
| :--- | ---: | ---: | :--- | :--- |
| Cheapest quoted heuristic (`SUP-C`) | ₹22,50,000 | Unverified | `BLOCKED` | Capacity unconfirmed (`₹450/u` indicative); cannot guarantee delivery |
| Accept delay (`SUP-B` standard) | ₹58,50,000 | 52h | `ELIGIBLE_HIGH_LOSS` | `₹32,50,000` purchase + `₹26,00,000` downtime |
| Expedite all (`SUP-B` 5,000 units) | ₹37,50,000 | 0h | `OVER_EXPEDITED` | `₹32,50,000` purchase + `₹5,00,000` freight |
| **ProofShift Safe Bridge (2,334 + 2,666)** | **₹34,83,400** | **0h** | **`RECOMMENDED`** | Saves `₹23,66,600` vs delay; `₹2,66,600` vs expedite all; `53.32%` qty reduction |
