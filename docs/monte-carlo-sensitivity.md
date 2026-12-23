# ProofShift — 10,000-Run Monte Carlo Sensitivity Engine

## Methodology (`src/domain/monte-carlo.ts`)
- **Label:** `User-Adjustable Stress Assumptions — Illustrative Sensitivity Simulation`.
- **Execution:** Non-blocking Web Worker (`src/workers/monte-carlo.worker.ts`) with `runIdRef` stale-response prevention, `Cancel`, `Reset assumptions`, and Common Random Numbers (CRN, seeded `mulberry32`) across all 4 strategies (`ACCEPT_DELAY`, `EXPEDITE_ALL`, `MINIMUM_SAFE_BRIDGE`, `CUSTOM_QUANTITY`).
- **Probability Separation (Independent Concepts):**
  - **On-Time Delivery Probability:** Evaluates actual arrival vs committed deadline for active legs only (`q = 0`: `stdArrival <= stdDeadline`; `q = orderQty`: `emgArrival <= emgDeadline`; split `0 < q < orderQty`: both legs on time).
  - **No-Stockout Probability:** Fraction of simulated futures with `downtime === 0`.
  - **Stockout Probability:** Fraction of simulated futures with `downtime > 0` (`noStockoutProbability + stockoutProbability = 1`).
- **Mandatory Fixture Verification (`tests/monte-carlo-sensitivity.test.ts`):**
  - Promised `96h`, actual `110h`, inventory runway `120h`: `onTimeDeliveryProbability = 0`, `stockoutProbability = 0`, `noStockoutProbability = 1`.
  - Additional verified cases: on-time delivery with insufficient runway (`130h <= 130h`, `120h` runway), split shipment with one late leg, exact deadline equality (`110h === 110h`), zero-variance deterministic parity (`₹58,50,000` / `₹37,50,000` / `₹34,83,400` / `₹34,90,000`), and convergence checkpoints (`1k / 5k / 10k`).
