# Implementation Plan — ProofShift (Documented Only)

No application code or dependencies have been initialized yet.

| Phase | Scope | Exit Gate |
| :--- | :--- | :--- |
| **Phase 1** | Google AI Studio extraction experiments (prompts, JSON schema, citation accuracy, prompt-injection tests) | Schema-validated extraction benchmarks & failure notes |
| **Phase 2** | Deterministic decision engine (`Decimal.js`, coverage, deadline, VoI, recovery simulation, state machine, invalidation) via strict TDD | `95%+` branch coverage, `fast-check` invariants, S1–S11 passing |
| **Phase 3** | Backend, MongoDB persistence, auth, Zero-ERP intake Route Handlers, idempotency, optimistic locking | Integration tests, auth/RBAC negative tests, `npm audit` |
| **Phase 3.5** | Independent core logic verification (cross-check math, concurrency, failure recovery, regression suite) | Signed verification report before UI build |
| **Phase 4** | Premium frontend & UX (Next.js App Router, Tailwind, `anti-slop-ui-registry`, `react-best-practices`) | War Room UI, deadline clock, dependency graph, replay drawer |
| **Phase 5** | E2E verification (`webapp-testing` / Playwright), deployment, README attribution & release verification | Fresh E2E green on final commit + demo script |
