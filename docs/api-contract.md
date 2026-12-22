# API Contract — ProofShift (`/api/v1`)

Machine-readable OpenAPI 3.1 spec: [docs/openapi.json](openapi.json).  
All responses wrap payload in `{ "ok": true|false, "requestId": "<uuid>", "data"?: ..., "error"?: { "code", "message", "details"? } }`.

## Endpoints Implemented (30 Route Handlers)
- **System:** `GET /api/v1/health`, `GET /api/v1/ready`
- **Auth:** `POST /api/v1/auth/login`, `POST /api/v1/auth/logout`, `GET /api/v1/auth/me`
- **Cases:** `GET /api/v1/cases?page=1&limit=20`, `POST /api/v1/cases`, `GET /api/v1/cases/:id`, `PATCH /api/v1/cases/:id`
- **Suppliers:** `GET /api/v1/cases/:id/suppliers`, `POST /api/v1/cases/:id/suppliers`, `PATCH /api/v1/cases/:id/suppliers/:supplierId`
- **Evidence:** `GET /api/v1/cases/:id/evidence`, `POST /api/v1/cases/:id/evidence`, `POST /api/v1/cases/:id/evidence/email`, `POST /api/v1/cases/:id/evidence/document` (multipart), `GET /api/v1/cases/:id/evidence/:evidenceId`, `POST /api/v1/cases/:id/evidence/:evidenceId/verify`, `POST /api/v1/cases/:id/evidence/:evidenceId/reject`
- **Decision Engine:** `POST /api/v1/cases/:id/analyze`, `GET /api/v1/cases/:id/recommendation`, `GET /api/v1/cases/:id/voi`, `GET /api/v1/cases/:id/deadline`, `GET /api/v1/cases/:id/impact?elapsedHours=2`, `GET /api/v1/cases/:id/dependency-graph`, `POST /api/v1/cases/:id/evidence-request`
- **Approval & Audit:** `POST /api/v1/cases/:id/approve`, `POST /api/v1/cases/:id/reject`, `POST /api/v1/cases/:id/execute`, `GET /api/v1/cases/:id/approval-history`, `GET /api/v1/cases/:id/audit`, `GET /api/v1/cases/:id/timeline`
- **Demo (disabled when `NODE_ENV=production` unless `ENABLE_DEMO_ENDPOINTS=true`):** `POST /api/v1/demo/seed`, `POST /api/v1/demo/reset`, `POST /api/v1/demo/simulate-late-email`

## Role Permissions
- `ANALYST`: Create cases, add suppliers, ingest evidence, run analysis.
- `QUALITY_LEAD`: Ingest, verify, or reject evidence; run analysis.
- `PROCUREMENT_MANAGER`: Approve, reject, and execute (simulated) recovery decisions.
- `AUDITOR`: Read-only access to cases, approvals, and audit trails.
- `ADMIN`: Workspace/demo management; **no** procurement approval/execution authority.
