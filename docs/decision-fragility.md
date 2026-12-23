# ProofShift — IMP-3: Decision Fragility & Boundary Simulator

## Purpose
Deterministically stress-tests an approved or proposed split-delivery recovery plan against operational, capacity, cost, governance, and timing perturbations without mutating authoritative case state.

## Architecture
- **Pure Domain Engine:** `src/domain/fragility.ts` (`evaluateDecisionFragility`) using `Decimal.js` with zero intermediate rounding.
- **Read-Only Service:** `src/backend/services/fragility-service.ts` loads authoritative case parameters and delegates to `evaluateDecisionFragility`.
- **Stateless API:** `POST /api/v1/cases/[id]/fragility` (`src/app/api/v1/cases/[id]/fragility/route.ts`) enforces tenant isolation and Zod validation without writing to MongoDB.
- **UI Drawer:** `src/components/impact/DecisionFragilityDrawer.tsx` (collapsed by default inside `RescuePlannerSection.tsx`), exposing delay, capacity, freight premium, consumption, approval delay, custom emergency quantity, cert-expiry, contradiction, and downtime-rate perturbations.

## Classifications
- `SAFE`: Buffer and physical stockout margins satisfied, economically advantageous, no governance hold.
- `BUFFER_VIOLATED`: Covers physical stockout but violates the safety buffer (`bufferMarginMinutes < 0`).
- `PHYSICAL_STOCKOUT`: Residual downtime > 0 hours.
- `ECONOMICALLY_DISADVANTAGEOUS`: Bridge cost exceeds or ties `ACCEPT_DELAY`.
- `WOULD_INVALIDATE`: Simulated cert expiry or pending contradiction triggers governance hold.
- `CAPACITY_INFEASIBLE`: Required bridge exceeds confirmed emergency capacity.
- `INSUFFICIENT_EVIDENCE`: Confirmed emergency capacity is missing (`null`).

## Computed Boundary Cliffs
- `maxSupplierDelayHours`
- `maxDailyConsumptionRate`
- `minEmergencyCapacityUnits`
- `maxApprovalDelayHours`
- `breakEvenFreightPremiumPerUnit`
- `nearestUnsafeAllocationUnits` (plus `unitCliffMessage` and `incrementalProtectionMessage`)
