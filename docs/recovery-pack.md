# ProofShift — Verified Recovery Pack & Governance (`Pillar 5`)

## Authoritative Implementation
- Domain Builder & PDF Renderer: `src/domain/recovery-pack.ts` (`buildRecoveryPackDocument`, `canonicalJson`, `computeRecoveryPackDigest`, `renderRecoveryPackPdf`)
- Service Layer: `src/backend/services/recovery-pack-service.ts` (`generateRecoveryPack`, `getStoredRecoveryPack`, `exportRecoveryPackPdf`, `verifyRecoveryPackReceipt`)
- HTTP Endpoints:
  - `POST /api/v1/cases/:id/recovery-pack`
  - `GET /api/v1/cases/:id/recovery-pack/:receiptId`
  - `GET /api/v1/cases/:id/recovery-pack/:receiptId/pdf`
  - `GET /api/v1/cases/:id/recovery-pack/:receiptId/json`
  - `POST /api/v1/cases/:id/recovery-pack/verify`

## Deliverables (Derived Strictly from Server-Side Records)
1. **Split Delivery PO Draft (`SIMULATED PROCUREMENT — DRAFT ONLY`)**: Single PO with Schedule A (Emergency Bridge) and Schedule B (Standard Balance), omitting empty schedules when 0 or full expedite.
2. **Supplier Dispatch Draft (`DRAFT_ONLY_NEVER_AUTO_SENT`)**: Preview, copy, and download text draft; never auto-sent.
3. **Financial Decision Justification**: Side-by-side comparison separating actuals, synthetic assumptions, and projected benefits (`53.32%` quantity reduction, `52h` downtime avoided, `₹23,66,600` savings vs delay).
4. **Tamper-Evident Audit Receipt**: Recursive sorted-key canonical JSON + Node `crypto` SHA-256 digest stored in `recovery_packs`, returning exact verification labels:
   - `"Integrity verified against stored receipt"`
   - `"Historical receipt — approval superseded"`
   - `"Document differs from stored receipt"`
   - `"Verification unavailable"`
5. **Real PDF Export (`%PDF-1.4`)**: Native Node PDF generator with Indian comma formatting, INR (`Rs.`), tables, page numbers, and draft watermark (`SIMULATED PROCUREMENT — DRAFT ONLY` or `SIMULATION PREVIEW — DRAFT ONLY`).

## Governance Status Codes
- `401` Unauthenticated
- `403` Insufficient role
- `409` Stale / superseded approval or `REVIEW_HOLD_CONTRADICTION`
- `422` Infeasible rescue plan or incomplete evidence
