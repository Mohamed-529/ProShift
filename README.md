# ProofShift — Manufacturing Recovery Intelligence

> *One supplier delay. How many units must you rescue?*

**Live Deployment:** [https://pro-shift-sigma.vercel.app](https://pro-shift-sigma.vercel.app)  
**Guided Mode:** Click **Start guided demo** on the homepage for a 7-step interactive walkthrough (`01`–`07`), or **Enter Recovery Desk** for free exploration.  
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

## Counterfactual Strategy Benchmark (Chennai Brake ECU Scenario)

All figures below are computed dynamically by `src/domain/rescue-planner.ts` (`Decimal.js`) for the illustrative Chennai Brake ECU scenario (`5,000` units, `120h` runway, `172h` revised arrival, `4h` safety buffer):

| Strategy | Total Projected Cost | Outcome |
| :--- | :---: | :--- |
| `ACCEPT_DELAY` | `₹58,50,000` | Line halts `52h` |
| `EXPEDITE_ALL` | `₹37,50,000` | Zero downtime, over-expedited |
| `MINIMUM_SAFE_BRIDGE` | **`₹34,83,400`** | **Zero downtime (`2,334` emergency + `2,666` standard)** |

- **Projected savings vs delay:** `₹23,66,600` (`52h` projected downtime avoided)
- **Projected savings vs full expedite:** `₹2,66,600` (`53.32%` fewer expedited units)
- **1,000-Scenario Seeded Benchmark (`seed 20261222`):** `ProofShift Safe Bridge` wins `537/1,000` scenarios outright (`220` ties, `908` feasible, `₹72,85,881` P95 total cost, `₹1,30,188` mean regret) vs `Cheapest Quoted` (`89` wins, `627` infeasible), `Accept Delay` (`70` wins, `95.35h` mean downtime), and `Expedite All` (`0` strict wins, `172` infeasible). Rendered interactively on the homepage (`#impact-trust`) and as a compact reference in the Screen 06 `Engineering Evidence & Benchmark` drawer.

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
5. **Pillar 5 — Verified Recovery Pack & Signed ERP Sandbox** (`src/domain/recovery-pack.ts`, `src/backend/services/recovery-pack-service.ts`, `src/backend/services/erp-dispatch-service.ts`)  
   Generates server-authoritative Split Delivery PO drafts, Supplier Dispatch drafts, Financial Justification, SHA-256 tamper-evident audit receipts, native `%PDF-1.4` Unicode exports (`pdf-lib` + `@pdf-lib/fontkit` with Noto Sans & Noto Sans Tamil), and HMAC-SHA256 signed ERP Sandbox webhook dispatch (`POST /api/v1/cases/[id]/recovery-pack/dispatch`).

### Additional Engineering & Risk Modules (`IMP-1` – `IMP-4`)

- **Decision Fragility Simulator (`IMP-3`, `src/domain/fragility.ts`):** Read-only counterfactual stress tester (`+0h..+72h` delay, capacity, freight, burn-rate, approval-delay, and cert-expiry perturbations) exposing exact tipping points (`Max Supplier Delay`, `Max Burn Rate`, `Break-Even Ceiling`, `57.6s` vs `96m` safety margin).
- **10,000-Run Web Worker Monte Carlo (`IMP-3`, `src/domain/monte-carlo.ts`):** Seeded CRN simulation computing `Expected Economic Loss`, `P50 Median`, `P95 Loss`, `CVaR 95%`, `On-Time Delivery`, `No-Stockout`, and `Feasibility Rate` in ~83ms without blocking UI.
- **DataCo V5 Historical Delivery Risk ML Proxy (`IMP-4`, `src/domain/delivery-risk-ml.ts`):** Trained on `62,897` real historical supply-chain orders (`ROC-AUC 0.746976`, Python/TS parity `<= 1e-6`), surfaced as an advisory proxy.
- **Live Ennore Port Marine Telemetry (`src/app/api/v1/external/port-conditions/route.ts`):** Real-time weather/wind telemetry for Ennore Port (`13.21°N, 80.32°E`) via Open-Meteo with `2500ms` timeout and deterministic fallback.
- **Multi-SKU BOM Blast-Radius & Margin-Optimal Rationing (`src/domain/bom-rationing.ts`, `/api/v1/cases/[id]/bom`):** Dynamic per-case `.csv` BOM import and interactive SKU editor ranking downstream product lines by `CRITICAL` priority and marginal contribution + SLA penalty avoided per component, extending critical-line survival runway for any case.
- **Multi-Supplier Capacity, MOQ & Landed-Cost Split Optimizer (`src/domain/multi-supplier-optimizer.ts`, `/api/v1/cases/[id]/multi-supplier-plan`):** Deterministic `Decimal.js` portfolio solver across arbitrary `N` suppliers combining fast partial-capacity bridges with low-cost bulk allocations under MOQ, lot-size, freight, duty/GST, and tooling setup costs.
- **Token-Scoped Live Supplier Counter-Quote Portal (`src/domain/quote-guardrails.ts`, `/supplier-quote/[token]`):** Issues single-use external RFQ response links for any supplier while keeping internal buyer walk-away price ceilings strictly private; incoming English / Tamil / Tanglish counter-quotes pass through contradiction validation into human Review Hold.
- **Global Dynamic Multi-Corridor Freight & Weather Shock (`src/domain/logistics-corridor.ts`, `/api/v1/cases/[id]/corridor-risk`):** Dynamically geocodes any supplier origin city and plant destination city worldwide via Open-Meteo across `ROAD`, `SEA`, and `AIR` freight corridors to quantify transit shock delay hours and decision cutoff compression.
- **Span-Jump Provenance & 4-Role Governance:** Extracted supplier claims highlight exact `[start:end]` character spans inside raw emails (`EmailReviewHoldView.tsx`), while strict RBAC enforces separation of duties across `ANALYST`, `QUALITY_LEAD`, `PROCUREMENT_MANAGER`, and `AUDITOR`.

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

- **Frontend:** Next.js 16 (App Router, Webpack, `experimental.staleTimes` 300s), React 19, TypeScript (strict), Tailwind CSS v4, Lucide icons, **MapLibre GL JS** natural `2D / 3D` corridor map (`MapLibreCorridorCanvas` with CARTO Voyager tiles + vector SVG fallback), `ImpactAndTrustBand` (original data provenance, interactive 1,000-scenario policy benchmark table, AI response guardrails, moving tech stack ticker), curved `#how-it-works` timeline with compact `@2026` footer, parallelized `demo/session` & `demo/preset` workspace hydration, `TelemetryBootOverlay`, idle route prefetching (`0` extra API calls on warm tab transitions), non-clickable sequential `FivePillarRail` with `?` status tooltips, and 5-column SVG Dependency Graph.
- **Domain Engine (`src/domain/`):** Pure deterministic `Decimal.js` modules (`money`, `inventory`, `eligibility`, `financial`, `voi`, `deadline`, `evidence-request`, `dependency-graph`, `state-machine`, `invalidation`, `rescue-planner`, `recovery-pack`).
- **AI Extraction & Grounding (`src/ai/`):** Official `@google/genai` SDK (`gemini-3.5-flash-lite` with `responseJsonSchema`) + deterministic offline multilingual adapter + strict provenance/negation/injection validator (`src/ai/validator.ts`).
- **Backend & Persistence (`src/backend/`, `src/app/api/v1/`):** 30+ Next.js Route Handlers, MongoDB Atlas (`mongodb` driver with multi-document transactions and pooled `globalThis` client caching), scrypt session auth + 4-role RBAC (`ANALYST`, `PROCUREMENT_MANAGER`, `QUALITY_LEAD`, `AUDITOR`), and Zod v4 request validation.
- **Document Export:** `pdf-lib` + `@pdf-lib/fontkit` with bundled Noto Sans & Noto Sans Tamil fonts for Unicode `%PDF-1.4` recovery packs.

---

## Verification & Quality Evidence

All checks below were executed on `main` (see [docs/production-readiness-audit.md](docs/production-readiness-audit.md), [docs/live-ai-evaluation.md](docs/live-ai-evaluation.md), [docs/final-independent-audit.md](docs/final-independent-audit.md), and [docs/deployment.md](docs/deployment.md)):

- **TypeScript & Lint:** `npm run typecheck` (`0` errors) and `npm run lint` (`0` errors, `0` warnings).
- **Production Build & Security:** `npm run build` (`next build --webpack`) succeeds cleanly; `npm audit --omit=dev` (`0` vulnerabilities); `0` secrets in `git ls-files` or `.next/static/`; `8/8` SSRF targets blocked (`400`/`422`); cross-tenant & RBAC matrix verified.
- **Domain & AI Coverage (`npm run test:coverage`):** `29/29` Vitest files passed; `95.59%` branch coverage (`>=95%`), `99.61%` statements/lines, `100%` functions.
- **Backend Service Coverage (`npm run test:backend:coverage`):** `10/10` files, `39/39` tests passed; `90.19%` branch coverage (`>=90%`).
- **AI Accuracy & Live Gemini Evaluation:**
  - `108/108` synthetic EN / Tamil / Tanglish / negation / prompt-injection documents: `precision = 1`, `recall = 1`, `f1 = 1`, `unsafeConfirmations = 0`.
  - `52/52` unseen documents: `fieldAccuracy = 1`, `numericalAccuracy = 1`, `falseConfirmations = 0`, `sourceGroundingAccuracy = 1`.
  - Bounded Live Gemini (`gemini-3.5-flash-lite`, [docs/live-ai-evaluation.md](docs/live-ai-evaluation.md)): `9/13` provider OK (`4` transient `503`s), `8/9` schema & verbatim grounding valid (`0` unsafe confirmations), plus Phase 3.6 Live Gemini HTTP E2E (`PASS`).
- **Playwright End-to-End & Mandatory Acceptance Gate (`next start`, `ERP_SANDBOX_ENABLED=false`):**
  - `6/6` Playwright suites passed (`black-box-acceptance`, `guided-journey`, `homepage-kit`, `original-36-browser`, `experience-and-acceptance`, `proofshift-browser`).
  - **Black-Box Matrix:** `8/8` screens, `5/5` pillars, `104/104` unique controls tested (`103` passed, `1` expected idle Cancel block, `uniqueUntested = 0`), `36/36` scenarios passed, `0` console/page/5xx errors, `BLACK_BOX_GATE: {"passed":true,"failures":[]}`.
  - **Warm Navigation Latency (`e2e/guided-journey.spec.ts`):** `150` warm transitions with `apiCalls = 0` (`median = 107ms` standalone / `165ms` batch, `p95 = 135ms` standalone / `245ms` batch).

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

## Deployment & Known Limitations

ProofShift runs natively on **Vercel** with **MongoDB Atlas** (no separate backend host required). See [docs/deployment.md](docs/deployment.md), [docs/erp-sandbox.md](docs/erp-sandbox.md), [docs/ai-reliability.md](docs/ai-reliability.md), and [vercel.json](vercel.json) for build settings and environment variables (`MONGODB_URI`, `MONGODB_DB_NAME`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_FALLBACK_MODEL`, `SESSION_TTL_HOURS`, `ENABLE_DEMO_ENDPOINTS`, `ALLOWED_ORIGINS`, `ERP_SANDBOX_ENABLED`, `ERP_SANDBOX_URL`, `ERP_WEBHOOK_SECRET`).

- **AI Limitations:** Live Gemini free-tier quotas (`15 RPM`) can return `429`/`503` under burst traffic; ProofShift caches validated extractions in MongoDB (`<=1h` TTL), supports optional `GEMINI_FALLBACK_MODEL`, and labels `PROVIDER_UNAVAILABLE` / `OFFLINE_DETERMINISTIC` explicitly without fabricating live AI results.
- **ERP Sandbox Limitations:** `ERP SANDBOX — SIMULATED PROCUREMENT` signs synthetic payloads with HMAC-SHA256 (`POST /api/v1/cases/[id]/recovery-pack/dispatch`) and uses an isolated local sandbox receiver unless `ERP_SANDBOX_ENABLED=true` with an HTTPS `ERP_SANDBOX_URL` and `ERP_WEBHOOK_SECRET`; it never transmits legal purchase orders or real supplier communications.

---

## License & Attribution

- **License:** [MIT License](LICENSE) (© 2026 ProofShift Contributors).
- **Attribution:** Independently built for manufacturing procurement recovery; third-party skill and open-source dependency attributions are documented in [docs/attribution.md](docs/attribution.md).
