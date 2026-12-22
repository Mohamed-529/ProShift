# ProofShift — Targeted UX, Performance & Pillar 05 Verification

**Baseline**: `51946fc3145fed7e864f3950f2d8981218c13008` | **Branch**: `main`

## 1. Listener Investigation & 0/50/100/150 Navigation Stability
Traced `process.on("newListener", "exit")` origins in `artifacts/final-targeted-review/bench-baseline.mjs`:
- **Origin**: All transient `exit` listeners (`3 → 6 → 5 → 4` in `dev`, `1 → 1` in `prod`) originate inside Next.js's own `node_modules/next/dist/server/node-environment-extensions/unhandled-rejection.external.js:206:43`, NOT from ProofShift application code (`0` `process.on` / `setMaxListeners` calls in `src/backend/`).
- **After browser close & idle**: `exit` returns to `1` in both `dev` and `prod`; `0` open TCP sockets; `0` Node warnings.
- **Production (`next start`, 150 warm cycles, meaningful content + primary action)**:
  - `median`: `114ms`, `p95`: `165ms`, `max`: `200ms`, `apiCalls`: `0`, `longTasks`: `1` (`53ms`), RSS `188.5 → 155.0 MB`, Heap `101.8 → 80.0 MB`.
- **Development (`next dev --webpack`, 150 warm cycles, meaningful content + primary action)**:
  - `median`: `473ms`, `p95`: `550ms`, `max`: `780ms`, `apiCalls`: `0`, RSS `1109.6 → 1135.8 MB`, Heap `481.3 → 510.4 MB`.

## 2. Shared Global Telemetry Bar (`OperationProgressProvider`)
- Single fixed `3px` top-edge line above the workspace header (`#E2E8F0` track, `#0F4C5C` petrol -> `#D95D39` burnt orange pending, `#15803D` emerald completion, `#B91C1C` crimson failure with Retry/Dismiss).
- ID-based overlapping operation tracking (`Map<string, ActiveOp>`) + stale/superseded request cancellation.
- Stale-while-revalidate `opacity-70` on workspace `<main>` during foreground refreshes; `WorkspaceProvider` preloads `initialRescuePlan` and `initialRecoveryPacks` for `0` redundant API calls across warm tab switches.

## 3. Target Screens & Pillar 05 Route
- **Screen 02 (`EvidencePriorityView.tsx`)**: 50/50 VoI Priority Matrix + Evidence Request & Expected Payoff card with EN/தமிழ் (TA) toggle, true normalized bars, `SUP-C` `₹6,90,000` / `SUP-A` `₹3,60,000` VoI math, `Inspect Expected Payoff`, `Prepare Evidence Request`, and `Copy Draft`.
- **Screen 06 (`RescuePlannerSection.tsx`)**: 40/60 Supply Chain Telemetry Map (`PortToPlantCorridorMap` with `caseTelemetry` + `xMidYMid meet`) + Scaled Runway Timeline (`96h → 168h (+72h)`, `170h` immediate, `172h` recovery, `100h` emergency) + Slider/Numeric/6 Milestones + Bottom Action Strip navigating to Pillar 05.
- **Dedicated Pillar 05 (`/cases/[id]/recovery-pack`, `VerifiedRecoveryPackView.tsx`)**: Read-only `GET /api/v1/cases/[id]/recovery-pack` & `[receiptId]` (never generates on GET), 2-panel Split Delivery PO Draft + Tamper-Evident Audit Receipt, `Awaiting Verification` before real `Verify Integrity` call, canonical SHA-256 copy, PDF/JSON exports, and historical/superseded receipt handling.
