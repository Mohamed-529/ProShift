# ProofShift — Final Experience & Acceptance Verification

**Baseline**: `bcfb04f599f1ce55a23ba01b76f5d6536126b83c` | **Branch**: `main`

## 1. Acceptance Corrections
- **1A. Localhost Startup & Lint**: Updated `package.json` `"dev": "next dev --webpack"`. Verified `npm run dev` serves `http://127.0.0.1:3000/` and `/api/v1/health` with HTTP `200`. Removed unused ESLint disable directive in `src/app/api/v1/cases/[id]/evidence/document/route.ts` (`0` errors, `0` warnings).
- **1B. Authoritative 2,400u Custom Plan Approval**: Verified in `e2e/experience-and-acceptance.spec.ts` BEFORE execution: `2,400` emergency / `2,600` standard (`₹34,90,000`, `96 min` flexibility) -> `Approve Selected (2,400u)` -> authoritative `SIMULATED PROCUREMENT — DRAFT ONLY` Recovery Pack + PDF/JSON parity.
- **1C. Custom 9-Day Email & Unicode PDF**: Fixed `src/ai/offline-adapter.ts` (`revised delivery ... in 9 days` + `expedite 3,100 units with confirmed allocation`), verified `4,250` bridge / `23.6h` downtime at `T+0h` in browser (`4,334` / `1,234` / `25.6h` at `T+2h` in `tests/phase-4-7-regressions.test.ts`), and verified `pdf-lib` + OFL Noto Sans / Noto Sans Tamil rendering of `₹` and Tamil glyphs.

## 2. Browser Acceptance & Visual Artifacts
- `e2e/experience-and-acceptance.spec.ts`: `1 passed (1.1m)` — Homepage (`#F5F6F3`, `1366×768` above-fold), 5-scene 25s cinematic (`Pause/Resume/Replay/Skip/Escape`), adaptive sidebar (`68px` -> `244px` overlay with `0px` content shift), **50 repeated route transitions** (`median=315ms` with video / `131ms` without video, `p95=450ms`, `apiCalls=0`), 9-day custom email (`4,250`/`4,251` bridge, `23.6xh` downtime), authoritative `2,400u` approval + pack (`₹34,90,000`, `96 min`), mobile `390×844` (`0px` overflow), `0` console/page errors.
- `e2e/proofshift-browser.spec.ts`: `1 passed (53.0s)` — Complete 6-screen operator flow, Presets A/B/C, 6 slider milestones (`0`, `2,000`, `2,167`, `2,334`, `2,400`, `5,000`), tampered receipt check, `AUDITOR` RBAC, 7 responsive viewports (`1920×1080` to `360×800`).
- Visual screenshots & contact sheet saved in `artifacts/final-ux-review/` (`01-homepage-desktop.png`, `02-homepage-mobile.png`, `03..07-cinematic-gate-*.png`, `08-sidebar-collapsed.png`, `09-sidebar-expanded.png`, `10-button-hover.png`, `12-recovery-desk.png` .. `18-recovery-pack.png`, `index.html`).
- Walkthrough video saved at `artifacts/final-ux-review/video/proofshift-walkthrough.webm`.
