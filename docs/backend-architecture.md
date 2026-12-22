# Backend Architecture — ProofShift (Phase 3)

## Layered Structure
- `src/app/api/v1/**`: Thin Next.js App Router Route Handlers (no business math inside routes).
- `src/backend/http.ts`: Request IDs, CSRF origin guard, auth session extraction, permission enforcement, JSON body limits.
- `src/backend/auth.ts`: `scryptSync` + `timingSafeEqual` password hashing, MongoDB `sessions` (`HttpOnly`, `SameSite=Lax`, `Secure` in prod), sliding-window rate limiter, least-privilege RBAC (`ADMIN`, `PROCUREMENT_MANAGER`, `QUALITY_LEAD`, `ANALYST`, `AUDITOR`).
- `src/backend/db.ts`: Pooled singleton `MongoClient`, automatic index initialization across 12 collections, `withTransactionOrAtomic()` supporting Atlas/replica-set transactions with atomic fallback.
- `src/backend/repositories.ts`: Tenant-scoped (`orgId`) MongoDB persistence, optimistic `version` locking, idempotency store, append-only audit log.
- `src/backend/doc-parser.ts`: Zero-ERP intake for `.eml`, `.txt`, `.csv`, text `.pdf` (encrypted/scanned PDFs route to `OCR_REQUIRED` / human review).
- `src/backend/services/*`: `case-service.ts`, `evidence-service.ts`, `decision-service.ts`, `approval-service.ts` delegating all math & transitions to `src/domain/` and `src/ai/`.
