# ProofShift — Cold-Start & Interaction Performance Analysis

## 1. Root Causes Identified
1. **Concurrent Cold Index Initialization (`src/backend/db.ts`)**: `getDb()` previously checked `indexedCache().has(cacheKey)` and only added `cacheKey` *after* `await ensureIndexes(db)`. Under cold workspace load, 6–11 concurrent API requests each executed all 15 `createIndex` calls simultaneously against MongoDB Atlas, causing 8–10s application-processing stalls.
2. **13-Request Sequential Waterfall (`src/hooks/useCaseWorkspace.ts`)**: Initial workspace render blocked on 3 sequential `Promise.all` batches (13 API requests including audit, graph, rescue plan, recovery packs, and readiness) before calling `setData()`.
3. **Sequential `scryptSync` + User Upserts (`src/backend/services/case-service.ts`)**: `seedSyntheticDemoWorkspace` computed `hashPassword(pwd)` 5 times sequentially and awaited 5 serial `updateOne` calls.
4. **Duplicate Client Requests (`useAuthSession.ts`, `AppShell.tsx`, `VerifiedRecoveryPackView.tsx`)**: Redundant `GET /api/v1/auth/me` after `enterDemo`/`switchDemoRole` and across `/` → `/cases/[id]`, duplicate `GET /api/v1/cases`, and serial `listRecoveryPacks` before `getRecoveryPack`.

## 2. Implemented Fixes
- **Concurrency-Safe Index Initialization (`src/backend/db.ts`)**: Shared in-flight `Promise<void>` per `uri::dbName` in `indexPromiseCache()`, deleting on failure for safe retry, plus `getDbMetrics()` instrumentation.
- **Progressive Workspace Loading (`src/hooks/useCaseWorkspace.ts`)**: Phase A fires 6 essential requests (`case`, `suppliers`, `evidence`, `deadline`, `recommendation`, `voi`) in 1 parallel batch and renders immediately; Phase B hydrates `approval-history`, `audit`, `impact`, `dependency-graph`, and `ready` in the background; `RescuePlannerSection` and `VerifiedRecoveryPackView` fetch on demand and cache per `${caseId}:v${version}`.
- **Parallel Demo Seeding & Direct Session Return (`case-service.ts`, `demo/session`, `demo/switch-role`, `useAuthSession.ts`)**: Single `hashPassword` + `Promise.all` user upserts, `userId` returned in demo/switch-role responses, and module-level session deduplication.

## 3. Measured Results (Un-Warmed Cold-Start Benchmark)
| Metric | Before | After (`prod`, 5 cold runs) | After (`dev`, cold) |
| :--- | :--- | :--- | :--- |
| **DB Connect / Index Init** | Concurrent 15x index storms (~8–10s) | `1` connect (`455ms`), `1` index init (`792ms`) | `1` connect (`590ms`), `1` index init (`808ms`) |
| **API Waterfall** | 13 calls / 3 serial batches | 6 essential calls (1 batch) + background | 6 essential calls (1 batch) + background |
| **Cold Demo Create** | ~2,200ms | `1,217ms` median (`1,784ms` p95) | `2,289ms` (route compile + seed) |
| **Cold First Workspace** | ~9,300ms | `2,083ms` median (`2,857ms` p95) | `11,891ms` (webpack dev compile) |
| **First Tab Visits (30 samples)** | 1,090–1,870ms | `144ms` median (`249ms` p95, `463ms` max) | `3,459ms` median (first route compile) |
| **Warm Tab Visits (30 samples)** | 2,000–5,000ms (prior) | `105ms` median (`170ms` p95, `173ms` max) | `946ms` median |
| **Button Feedback** | — | `22ms` median (`39ms` p95) | `267ms` |
| **Role Switch** | — | `198ms` median (`245ms` p95) | `3,339ms` |
| **Hard Refresh** | — | `1,046ms` median (`1,149ms` p95) | `4,927ms` |
