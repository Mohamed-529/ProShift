# ProofShift — Navigation Performance Report

## Root Cause of Prior 2–5s Tab-Switch Lag
1. Each of the 6 routes (`/cases/[id]`, `/evidence-priority`, `/approval`, `/review-hold`, `/reopening`, `/impact-audit`) previously mounted an independent `<CaseWorkspacePage>` without a shared layout.
2. Every tab transition unmounted `AppShell`, re-fetched `/api/v1/auth/me`, and re-triggered all 11 case/analysis API requests from scratch.
3. `package.json` `dev` script used `next dev` (Turbopack) instead of `next dev --webpack`.

## Implemented Optimizations
- Created persistent shared layout (`src/app/cases/[id]/layout.tsx` + `src/components/layout/WorkspaceProvider.tsx`).
- Preserved `AppShell`, `AuthSession`, `CaseWorkspaceData`, and `FivePillarRail` in memory across all 6 sub-routes.
- Added `<Link prefetch>` on all sidebar links, thin petrol top progress indicator, and layout-matched porcelain shimmer skeletons (`ps-skeleton`).
- Updated `package.json` `"dev": "next dev --webpack"` and verified `http://127.0.0.1:3000/` + `/api/v1/health` return HTTP `200`.

## Measured Warm Tab Navigation (`e2e/experience-and-acceptance.spec.ts`, `next start`)
- **Preloaded Rescue Plan**: `useCaseWorkspace` preloads `initialRescuePlan` in batch 2 so `Impact & Audit` tab switches incur zero extra requests.
- **50 Repeated Transitions across all 6 screens (with Playwright video recording)**:
  - **Median**: `315ms` (without video encoding overhead: `131ms` median, `241ms` p95)
  - **p95**: `450ms` (previously `2,000–5,000ms`)
  - **API calls during 50 warm transitions**: `0` (previously `163` total requests across navigation)
- **Listener Stability**: Verified `0` `process.on` or `setMaxListeners` calls in `src/backend/` (prior `11 exit / Socket` warnings originated from Next.js webpack HMR stream workers in dev, not application leaks).
