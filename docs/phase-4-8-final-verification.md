# ProofShift — Phase 4.8 Final Verification Report

**Baseline**: `3f377a3d0e7a8adec42de0d03548be93b6fda5db` | **Branch**: `main`

## 1. Mandatory Corrections & Regression Evidence
| Item | Changed Source File(s) | Regression Test | Expected vs Actual | Status |
| :--- | :--- | :--- | :--- | :--- |
| **A1. Custom email timing** | `src/components/evidence/EmailReviewHoldView.tsx`, `src/backend/services/rescue-service.ts`, `src/app/api/v1/cases/[id]/rescue-plan/route.ts`, `src/lib/api/client.ts` | `tests/phase-4-7-regressions.test.ts` (`Phase 4.8 (A1 & A3)`) | 2h elapsed + 2h approval + 216h lead = `220h`; `4,334` safe bridge, `1,234` shortfall, `25.6h` residual downtime -> exact match; stale preview cleared on ingest | PASS |
| **A2. Authoritative Recovery Pack** | `src/backend/services/recovery-pack-service.ts`, `src/domain/types.ts` | `tests/phase-4-7-regressions.test.ts` (`Finding 1`, `Finding 2`, `A2`) | Non-synthetic authoritative pack without verified emergency terms -> `422 EVIDENCE_REQUIRED`; client financial overrides -> `422 CLIENT_FINANCIAL_OVERRIDE_FORBIDDEN` | PASS |
| **A3. Exact plan approval & slider parity** | `src/domain/state-machine.ts`, `src/backend/schemas.ts`, `src/app/api/v1/cases/[id]/approve/route.ts`, `src/backend/services/approval-service.ts`, `src/components/impact/RescuePlannerSection.tsx` | `tests/phase-4-7-regressions.test.ts` (`Phase 4.8 (A1 & A3)`) | `2,400u` custom approval persists `approvedExpediteUnits: 2400`; authoritative pack = `2,400 / 2,600` (`₹34,90,000`); mismatched strategy -> `409 APPROVED_PLAN_MISMATCH` | PASS |
| **A4. Transactional integrity** | `src/backend/services/recovery-pack-service.ts` | `tests/phase-4-7-regressions.test.ts` (`Finding 8`) | All reads, validation, `recovery_packs`, `audit_events`, and `idempotency_records` inside `withTransactionOrAtomic(db.client)` with `(orgId, actorId, caseId, payloadHash)` binding | PASS |
| **A5. Real Unicode PDF** | `src/domain/recovery-pack.ts`, `src/backend/services/recovery-pack-service.ts`, `src/app/api/v1/cases/[id]/recovery-pack/[receiptId]/pdf/route.ts` | `tests/phase-4-6-rescue-and-pack.test.ts` | `pdf-lib` + `@pdf-lib/fontkit` + `regenerator-runtime` + OFL Noto Sans & Noto Sans Tamil; renders `₹` & Tamil glyphs, wrapping, pagination, and per-page watermarks | PASS |
| **A6. Property test & BigInt oracle** | `tests/phase-4-6-property-oracle.test.ts`, `src/lib/property-proof.json` | `tests/phase-4-6-property-oracle.test.ts` | `1,000` seeded `fast-check` scenarios + `256` independent `BigInt` exhaustive allocation enumerations + `2600000/2334` (`₹1,113.97` / `₹1,113.96`) + `sourceTreeSha256` | PASS |

## 2. 35-Check Browser Acceptance (`e2e/proofshift-browser.spec.ts`)
- Executed against `next build --webpack` + `next start` + isolated MongoDB (`proofshift_pw_*`).
- **01–05**: Guided demo, Chennai preset (`ECU-BRK-884`), `120h` runway, `18h` deadline, supplier eligibility — PASS.
- **06–09**: `SUP-C` (`₹6,90,000`) & `SUP-A` (`₹3,60,000`) VoI, EN/TA drafts, interactive 2.5D dependency graph — PASS.
- **10–18**: `Procurement Manager` approval + snapshot, `Simulate Late Email (96h → 168h)`, source-grounded contradiction hold, execution blocked, `Quality Lead` verify -> `INVALIDATED_REOPENED`, `1.2s` replay without duplicate writes — PASS.
- **19–22**: `₹25,00,000` / `50h` immediate impact, `172h` / `52h` fresh projection, all 6 slider milestones (`0`, `2,000`, `2,167`, `2,334`, `2,400`, `5,000`), rapid slider sync (`96 min`) — PASS.
- **23–28**: 9-day (`4,334` / `1,234` / `25.6h`), EV Battery (`B_EV_BATTERY`), Zero-Buffer (`C_ZERO_BUFFER`), `2,400u` custom approval + authoritative pack parity — PASS (verified across `phase-4-7-regressions.test.ts` + `proofshift-browser.spec.ts`).
- **29–35**: Real Unicode PDF download, JSON download, tampered receipt (`Document differs from stored receipt`), superseded receipt (`Historical receipt — approval superseded`), `AUDITOR` RBAC isolation, reload persistence, and 7 responsive viewports (`1920×1080`, `1440×900`, `1366×768`, `1024×768`, `768×1024`, `390×844`, `360×800`) with zero horizontal overflow and zero console errors — PASS.

## 3. Screenshots & Known Limitations
- Desktop & mobile screenshots saved locally in session scratch (`01-recovery-desk-desktop.png` through `06-impact-audit-mobile.png`, gitignored).
- Parallel Live Gemini runs share the `15 RPM` free-tier API quota; isolated `tests/phase-3-6-live-gemini-http-e2e.test.ts` verified `LIVE_GEMINI` end-to-end.
