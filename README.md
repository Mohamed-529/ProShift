# ProofShift — Manufacturing Recovery Intelligence

> *Know what to verify. Know when to act.*

**Live Deployment:** [https://pro-shift-sigma.vercel.app](https://pro-shift-sigma.vercel.app)  
**Full Browser Walkthrough Video:** [Watch `proofshift-walkthrough.webm`](docs/showcase/video/proofshift-walkthrough.webm)  
**License:** [MIT License](LICENSE)

ProofShift is an evidence-governed AI procurement recovery engine for manufacturing supply chains. When a critical component supplier slips or sends contradictory updates, ProofShift computes which missing fact changes the cheapest viable decision, how many hours remain before assembly-line stockout, when an existing approval must automatically reopen, how to size a split-delivery bridge shipment with `Decimal.js` precision, and seals a tamper-evident SHA-256 + Unicode PDF recovery pack — while keeping authorized humans in control.

![ProofShift Overview Homepage](docs/showcase/screenshots/screen-01-homepage.png)

---

## Why ProofShift?

| Existing Tools | ProofShift |
| :--- | :--- |
| Assume supplier data is static and clean at decision time | Quantifies **Value of Information (VoI)** to rank which missing document changes the optimal supplier |
| Track static contract dates | Computes a live **Decision Cutoff** tied to assembly-line stockout runway and fallback lead time |
| Leave stale approvals active after late supplier emails | Enforces **Review Hold** and **Automatic Approval Reopening** (`APPROVED` → `INVALIDATED_REOPENED`) |
| Rely on unverified LLM math | Runs deterministic **`Decimal.js`** math, verified against independent `BigInt` oracles and `1,000+` `fast-check` property trials |
| Trust ungrounded AI extractions | Enforces strict **field-level provenance, negation/semantic grounding, and prompt-injection blocking** across English, Tamil, and Tanglish |

---

## The Five Pillars

1. **Pillar 1 — Value of Information (VoI) Engine** (`src/domain/voi.ts`)  
   Quantifies the expected monetary value of collecting each missing supplier fact (`₹6,90,000` on Supplier C capacity proof vs `₹3,60,000` on Supplier A in the Chennai Brake ECU scenario) and drafts targeted bilingual (**English + Tamil**) supplier clarification requests.
2. **Pillar 2 — Dynamic Decision Cutoff Engine** (`src/domain/deadline.ts`)  
   Computes exact safe waiting windows (`18h` cutoff before `120h` stockout given a `96h` verified fallback, `2h` approval SLA, and `4h` safety buffer).
3. **Pillar 3 — Zero-ERP Intake, Review Hold & Self-Invalidating Approvals** (`src/domain/invalidation.ts`, `src/domain/state-machine.ts`)  
   Ingests raw supplier emails, `.txt`, `.pdf`, and `.csv` documents. Material contradictions pause execution in `REVIEW_HOLD` until `QUALITY_LEAD` verification, automatically reopening unexecuted approvals (`96h` → `168h` delay = `50h` downtime, `₹25,00,000` exposure).
4. **Pillar 4 — Rescue Planner (`Decimal.js`)** (`src/domain/rescue-planner.ts`, `src/backend/services/rescue-service.ts`)  
   Models continuous 24h inventory burn and sizes split-delivery bridge shipments (`2,334` emergency + `2,666` standard units = `₹34,83,400`, saving `₹23,66,600` vs waiting and `₹2,66,600` vs full expedite) with an interactive allocation slider.
5. **Pillar 5 — Verified Recovery Pack** (`src/domain/recovery-pack.ts`, `src/backend/services/recovery-pack-service.ts`)  
   Generates server-authoritative Split Delivery PO drafts, Supplier Dispatch drafts, Financial Justification, SHA-256 tamper-evident audit receipts, and native `%PDF-1.4` Unicode exports (`pdf-lib` + `@pdf-lib/fontkit` with Noto Sans & Noto Sans Tamil).

---

## Visual Showcase

### Story & Architecture Walkthrough
![How It Works — From a Late Email to a Recovery Plan](docs/showcase/screenshots/how-it-works-1440x900.png)

### 8-Screen Production Workspace (`Porcelain Industrial` Design System)

| Screen | Preview |
| :--- | :--- |
| **01 · Homepage & 5-Stage Scrollytelling** | ![Homepage](docs/showcase/screenshots/screen-01-homepage.png) |
| **02 · Recovery Desk (Pillar 2 — 18h Cutoff)** | ![Recovery Desk](docs/showcase/screenshots/screen-02-recovery-desk.png) |
| **03 · Evidence Priority & Bilingual Request (Pillar 1 — VoI)** | ![Evidence Priority](docs/showcase/screenshots/screen-03-evidence-priority.png) |
| **04 · Human Approval & Dependency Graph** | ![Approval and Decision Graph](docs/showcase/screenshots/screen-04-approval-graph.png) |
| **05 · Supplier Email & Review Hold (Pillar 3)** | ![Email and Review Hold](docs/showcase/screenshots/screen-05-review-hold.png) |
| **06 · Automatic Approval Reopening** | ![Automatic Approval Reopening](docs/showcase/screenshots/screen-06-reopening.png) |
| **07 · Financial Impact, Rescue Planner & Audit (Pillar 4)** | ![Impact, Rescue Planner, and Audit](docs/showcase/screenshots/screen-07-impact-audit.png) |
| **08 · Verified Recovery Pack & SHA-256 Receipt (Pillar 5)** | ![Verified Recovery Pack](docs/showcase/screenshots/screen-08-recovery-pack.png) |

> **Full Recorded Walkthrough:** [docs/showcase/video/proofshift-walkthrough.webm](docs/showcase/video/proofshift-walkthrough.webm)

---

## Architecture & Tech Stack

- **Frontend:** Next.js 16 (App Router, Webpack), React 19, TypeScript (strict), Tailwind CSS v4, Lucide icons, persistent `WorkspaceProvider` with preloaded rescue plans (`0` extra API calls on warm tab transitions).
- **Domain Engine (`src/domain/`):** Pure deterministic `Decimal.js` modules (`money`, `inventory`, `eligibility`, `financial`, `voi`, `deadline`, `evidence-request`, `dependency-graph`, `state-machine`, `invalidation`, `rescue-planner`, `recovery-pack`).
- **AI Extraction & Grounding (`src/ai/`):** Official `@google/genai` SDK (`gemini-3.5-flash-lite` with `responseJsonSchema`) + deterministic offline multilingual adapter + strict provenance/negation/injection validator (`src/ai/validator.ts`).
- **Backend & Persistence (`src/backend/`, `src/app/api/v1/`):** 30+ Next.js Route Handlers, MongoDB Atlas (`mongodb` driver with multi-document transactions and pooled `globalThis` client caching), scrypt session auth + 4-role RBAC (`ANALYST`, `PROCUREMENT_MANAGER`, `QUALITY_LEAD`, `AUDITOR`), and Zod v4 request validation.
- **Document Export:** `pdf-lib` + `@pdf-lib/fontkit` with bundled Noto Sans & Noto Sans Tamil fonts for Unicode `%PDF-1.4` recovery packs.

---

## Verification & Quality Evidence

All checks below were executed on `main` (see [docs/final-independent-audit.md](docs/final-independent-audit.md), [docs/phase-4-8-final-verification.md](docs/phase-4-8-final-verification.md), and [docs/deployment.md](docs/deployment.md)):

- **TypeScript & Lint:** `npm run typecheck` (`0` errors) and `npm run lint` (`0` errors, `0` warnings).
- **Production Build:** `npm run build` (`next build --webpack`) succeeds cleanly.
- **Domain & AI Coverage:** `21/21` Vitest files, `115/115` tests passed; `95.51%` branch coverage (`>=95%`), `99.57%` statements/lines, `100%` functions.
- **Backend Service Coverage (`npm run test:backend:coverage`):** `7/7` files, `25/25` tests passed; `90.42%` branch coverage (`>=90%`).
- **AI Accuracy & Safety Corpora:**
  - `108/108` synthetic EN / Tamil / Tanglish / negation / prompt-injection documents: `precision = 1`, `recall = 1`, `f1 = 1`, `unsafeConfirmations = 0`.
  - `52/52` unseen documents: `fieldAccuracy = 1`, `numericalAccuracy = 1`, `falseConfirmations = 0`, `sourceGroundingAccuracy = 1`.
  - Bounded Live Gemini (`gemini-3.5-flash-lite`) HTTP E2E verified (`LIVE_GEMINI_HTTP_E2E_MODE: LIVE_GEMINI`).
- **Playwright End-to-End & Mandatory Acceptance Gate (`npx playwright test --workers=1 --reporter=line`):**
  - `5/5` Playwright suites passed (`black-box-acceptance`, `homepage-kit`, `original-36-browser`, `experience-and-acceptance`, `proofshift-browser`).
  - **Black-Box Matrix:** `8/8` screens, `5/5` pillars, `86/86` unique controls tested (`uniqueUntested = 0`), `36/36` scenarios passed, `0` console/page/5xx errors, `BLACK_BOX_GATE: {"passed":true,"failures":[]}`.
  - **Negative Gate Proof (`tests/acceptance-gate.test.ts`):** `8/8` tests prove the gate fails on untested controls, failed controls, `<86` discovered controls, `>1` blocked controls, `<36` scenarios, `<8` screens, `<5` pillars, or runtime errors.
  - **Navigation Latency:** `NAV_50_METRICS: median = 262ms, p95 = 362ms, apiCalls = 0` across 50 warm tab transitions.

---

## Local Development

```bash
npm ci
cp .env.example .env.local   # Configure MONGODB_URI (and optional GEMINI_API_KEY)
npm run dev                  # http://localhost:3000 (click "Enter Recovery Desk")
```

### Verification Commands

```bash
npm run typecheck
npm run lint
npm run test:coverage
npm run test:backend:coverage
npm run build
npx playwright test --workers=1 --reporter=line
```

---

## Deployment (Vercel + MongoDB Atlas)

ProofShift runs natively on **Vercel** with **MongoDB Atlas** (no separate backend host required). See [docs/deployment.md](docs/deployment.md) and [vercel.json](vercel.json) for exact build settings and environment variables (`MONGODB_URI`, `MONGODB_DB_NAME`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `SESSION_TTL_HOURS`, `ENABLE_DEMO_ENDPOINTS`, `ALLOWED_ORIGINS`).

---

## License & Attribution

- **License:** [MIT License](LICENSE) (© 2026 ProofShift Contributors).
- **Attribution:** Independently built for manufacturing procurement recovery; third-party skill and open-source dependency attributions are documented in [docs/attribution.md](docs/attribution.md).
