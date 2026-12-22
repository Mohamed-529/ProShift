# Architecture — ProofShift

**Style:** Modular monolith (Next.js App Router + TypeScript strict mode + Route Handlers + MongoDB + Zod + Decimal.js + Gemini structured outputs + Tailwind CSS). No separate Python backend, microservices, or unnecessary agent frameworks.

## 1. System Diagram
```mermaid
flowchart TD
  UI["Next.js App Router UI (Tailwind)"] --> API["Route Handlers (/api/*, Zod Validation, Auth)"]
  API --> SVC["Application Services (Orchestration, Idempotency)"]
  SVC --> DOM["Pure Domain Engine (Decimal.js, VoI, Deadline, State Machine, Invalidation)"]
  SVC --> AI["AI Adapter (Gemini Structured Output + Citation Check + Fallback)"]
  SVC --> DB["MongoDB Repository (Snapshots, Evidence, Immutable Audit Log)"]
  SVC --> PARSE["Zero-ERP Intake Parser (Email / PDF / CSV — Untrusted Data)"]
```

## 2. Module Boundaries
- `src/domain/`: Zero-I/O pure functions (`money.ts`, `coverage.ts`, `deadline.ts`, `voi.ts`, `simulation.ts`, `state-machine.ts`, `invalidation.ts`, `evidence.ts`).
- `src/schemas/`: Zod schemas for domain models, API payloads, and AI extraction contracts.
- `src/services/`: Use-case orchestration (`intake-service.ts`, `decision-service.ts`, `approval-service.ts`, `revalidation-service.ts`).
- `src/adapters/`: Replaceable interfaces (`ai-extractor.ts`, `doc-parser.ts`, `repository.ts`, `auth.ts`).
- `src/app/`: Route Handlers and thin React UI pages (Phase 4).

## 3. MongoDB Collections
| Collection | Purpose | Key Indexes |
| :--- | :--- | :--- |
| `recovery_cases` | Active incident, state, version (`optimistic locking`), inventory params | `{ caseId: 1 }` unique |
| `suppliers` | Supplier profiles, baseline quote params, eligibility | `{ caseId: 1, supplierId: 1 }` unique |
| `evidence` | Versioned evidence records with `contentHash`, status, dependencies | `{ caseId: 1, contentHash: 1 }` unique, `{ caseId: 1, supplierId: 1, claimType: 1 }` |
| `decision_snapshots` | Immutable snapshots captured at every approval | `{ caseId: 1, snapshotId: 1 }` unique |
| `audit_events` | Append-only event history (`actorId`, `role`, `from`, `to`, `reason`, `evidenceIds`) | `{ caseId: 1, createdAt: 1 }`, `{ idempotencyKey: 1 }` unique sparse |
| `users` | Authenticated reviewers & roles (`PROCUREMENT_MANAGER`, `ANALYST`, `QUALITY_LEAD`) | `{ email: 1 }` unique |

## 4. API Contracts (Summary)
| Method | Endpoint | Purpose | Auth / Guard |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/cases` | Create recovery case from scenario or intake | Authenticated |
| `GET` | `/api/cases/:id` | Fetch case, evidence, VoI ranking, deadline, snapshots | Authenticated |
| `POST` | `/api/cases/:id/intake` | Upload raw email/PDF/CSV (size/MIME/idempotency checked) | Authenticated |
| `POST` | `/api/cases/:id/evaluate` | Run deterministic VoI + deadline + recovery simulation | Authenticated |
| `POST` | `/api/cases/:id/evidence-request` | Draft targeted supplier clarification email (human sends) | Authenticated |
| `POST` | `/api/cases/:id/approve` | Record human approval + immutable snapshot (`expectedVersion`) | `PROCUREMENT_MANAGER` |
| `POST` | `/api/cases/:id/reject` | Reject recommendation with mandatory rationale | `PROCUREMENT_MANAGER` |
| `POST` | `/api/cases/:id/execute` | Mark approved plan executed (irreversible without escalation) | `PROCUREMENT_MANAGER` |
| `GET` | `/api/cases/:id/audit` | Retrieve immutable chronological audit trail & replay data | Authenticated |

## 5. Security Boundaries & Failure Recovery
- **Auth:** Server-verified sessions (`HttpOnly`, `SameSite=Lax`). Demo reviewer login clearly labeled as demo auth (never fake header trust).
- **Untrusted Docs:** File allowlist (`.pdf`, `.csv`, `.txt`, `.eml`), size cap, sanitized rendering, prompt-injection delimiters, strict Zod `additionalProperties: false` schema rejection.
- **Provider Failure:** Gemini timeout/429/invalid JSON -> explicit `EXTRACTION_DEGRADED` status logged to audit; never invents fallback supplier prices or lead times.
- **Concurrency:** `expectedVersion` optimistic locking on every state mutation (`409 Conflict` on stale write).
- **Idempotency:** Duplicate `idempotencyKey` or evidence `contentHash` returns existing result cleanly without duplicate audit rows.
