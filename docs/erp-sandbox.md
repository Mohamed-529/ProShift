# ProofShift — Signed ERP Sandbox Dispatch (`ERP SANDBOX — SIMULATED PROCUREMENT`)

## Purpose
Screen 08 (`Verified Recovery Pack`) includes a collapsible **ERP Sandbox Integration** panel that dispatches the approved split-delivery payload to a server-configured sandbox webhook (or an isolated local sandbox receiver when external configuration is absent) via `POST /api/v1/cases/[id]/recovery-pack/dispatch`.

## Security & Governance Controls
- **No user-supplied URLs:** `DispatchBodySchema` accepts only `receiptId` and `idempotencyKey`. Destination URLs are read strictly from server environment variables (`ERP_SANDBOX_ENABLED`, `ERP_SANDBOX_URL`, `ERP_WEBHOOK_SECRET`).
- **HTTPS & No Redirects:** External destinations must use `https://`, cannot target loopback/internal/metadata hosts, and use `redirect: "manual"` (3xx responses are rejected).
- **HMAC-SHA256 Signing:** Signs `${timestampIso}.${eventId}.${canonicalJson(payload)}` with Node `crypto.createHmac("sha256", secret)` and verifies with `crypto.timingSafeEqual`.
- **RBAC & Approval Freshness:** Requires `DECISION_EXECUTE` (`PROCUREMENT_MANAGER` only). Rejects `REVIEW_HOLD`, `INVALIDATED_REOPENED`, pending contradictions, or superseded approval snapshots (`409`).
- **Idempotency & Audit:** Persists dispatch attempts and acknowledgements in `erp_dispatches` keyed by `(orgId, caseId, idempotencyKey)` and appends `ERP_SANDBOX_DISPATCHED` to `audit_events`.
- **Honest Simulation:** Clearly labeled `ERP SANDBOX — SIMULATED PROCUREMENT` (`syntheticOnly: true`). Never sends real supplier POs or exposes secrets.
