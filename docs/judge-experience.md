# ProofShift — 3-Minute Guided Incident Mode & Counterfactual Benchmark

## Core Narrative
**"One supplier delay. How many units must you rescue?"**
1. *What evidence should we verify first?* — Value of Information (`₹6,90,000` on Supplier C capacity proof).
2. *How long can we safely wait?* — Dynamic Decision Cutoff (`18h` before `120h` stockout).
3. *What is the minimum shipment needed?* — Split-delivery bridge sizing (`2,334` emergency + `2,666` standard units).

## Illustrative Counterfactual Benchmark (Chennai ECU-BRK-884)
Computed dynamically by `src/domain/rescue-planner.ts` (`Decimal.js`):
- `ACCEPT_DELAY`: `₹58,50,000`
- `EXPEDITE_ALL`: `₹37,50,000`
- `MINIMUM_SAFE_BRIDGE`: `₹34,83,400`
- Projected savings vs delay: `₹23,66,600` (`52h` projected downtime avoided)
- Projected savings vs full expedite: `₹2,66,600` (`53.32%` fewer expedited units)

## 7-Step Guided Experience (`src/components/layout/GuidedIncidentBar.tsx`)
Launched from **"Start guided demo"** on `/` (`?guided=1`). Supports `Back`, `Next`, `Exit`, `Resume Guided Mode`, `Restart`, keyboard navigation (`ArrowLeft`/`ArrowRight`/`Escape`), mobile layouts, `prefers-reduced-motion`, and `sessionStorage` refresh recovery. Guided mode never auto-approves, auto-verifies, or auto-dispatches; each step advances only on actual backend state.
