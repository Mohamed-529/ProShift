# ProofShift — Phase 5 Deployment Guide

## 1. Hosting Verdict: Vercel Alone Is Sufficient (Render Not Required)
- **Architecture**: Next.js 16 App Router SSR + stateless `/api/v1/*` Route Handlers, MongoDB Atlas (`MONGODB_URI`, pooled `MongoClient` cached on `globalThis`), and `@google/genai` HTTPS calls.
- **No background workers, WebSockets, or local disk persistence**: PDF generation (`pdf-lib` + `@pdf-lib/fontkit`) streams in-memory `application/pdf` responses.
- **Render**: Not needed unless you later add long-running background daemons.

## 2. Exact Vercel Configuration
- **Framework Preset**: `Next.js`
- **Root Directory**: `.` (repository root)
- **Node.js Version**: `22.x` (or `20.x`)
- **Install Command**: `npm ci`
- **Build Command**: `npm run build` (runs `next build --webpack` per `package.json` & `next.config.ts`)
- **Output Directory**: `.next` (Next.js default)
- **Function Timeout (`vercel.json`)**: `maxDuration: 30` for `src/app/api/**/*.ts` (accommodates cold MongoDB Atlas connection + Live Gemini extraction).

## 3. Environment Variables (Exact Names & Values)
Set in **Vercel Project Settings -> Environment Variables** (Production & Preview):

| Variable | Value / Format | Required |
| :--- | :--- | :--- |
| `MONGODB_URI` | `mongodb+srv://<user>:<pass>@<cluster>.mongodb.net/?retryWrites=true&w=majority` | Yes |
| `MONGODB_DB_NAME` | `proofshift` | Yes |
| `GEMINI_API_KEY` | `<your-google-ai-studio-api-key>` | Yes (for Live Gemini) |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Recommended |
| `GEMINI_FALLBACK_MODEL` | `<optional-secondary-gemini-model>` (e.g. `gemini-2.5-flash`) | Optional |
| `SESSION_TTL_HOURS` | `12` | Optional (default `12`) |
| `ENABLE_DEMO_ENDPOINTS` | `true` (required in `production` for Guided Demo `/api/v1/demo/session`) | Yes for demo |
| `ALLOWED_ORIGINS` | `https://<your-app>.vercel.app` (comma-separated if custom domain added) | Yes |
| `ERP_SANDBOX_ENABLED` | `false` (`true` only when external HTTPS sandbox webhook is configured) | Optional |
| `ERP_SANDBOX_URL` | `https://<approved-sandbox-host>/webhook` | Optional |
| `ERP_WEBHOOK_SECRET` | `<hmac-sha256-signing-secret>` | Optional |

> Never commit `.env.local` or real credentials. Set `NODE_ENV=production` is automatic on Vercel.

## 4. Setup Order
1. **MongoDB Atlas**: Allow network access (`0.0.0.0/0` or Vercel egress) and verify replica-set connection string (`MONGODB_URI`) for multi-document transactions.
2. **Vercel Import**: Connect `Mohamed-529/ProShift` (`main` branch), set Build Command `npm run build` and Install Command `npm ci`.
3. **Environment Variables**: Add all 7 variables above in Vercel before first deploy; set `ALLOWED_ORIGINS` to the assigned `.vercel.app` URL (redeploy once if domain was assigned after first deploy).
4. **Deploy & Verify**:
   - `GET https://<your-app>.vercel.app/api/v1/health` -> `200` `{ "status": "healthy" }`
   - Open `/` -> verify Porcelain Industrial hero & 5-stage walkthrough
   - Click `Enter Recovery Desk` -> verify `POST /api/v1/demo/session` creates isolated workspace and loads Screen 01–08.
