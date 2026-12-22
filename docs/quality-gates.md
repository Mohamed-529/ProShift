# Quality Gates — ProofShift

Every development phase must pass **all applicable gates** before moving to the next phase.

## Universal Phase Gates
- [ ] Relevant automated tests pass (`0` failing, `0` skipped without documented reason).
- [ ] TypeScript typecheck passes (`0` errors, `0` unapproved `any`).
- [ ] Linter passes (`0` unresolved errors).
- [ ] Build succeeds cleanly with no unexplained warnings or errors.
- [ ] Security review completed against `docs/security-checklist.md`.
- [ ] Failure and recovery paths explicitly tested (invalid input, missing data, provider timeout, stale version).
- [ ] Regression tests for all previously completed phases still pass.
- [ ] Known limitations and mock/simulated boundaries documented honestly.

## Critical Decision Logic Gates (Phase 1+)
- [ ] **95%+ branch coverage** target on core decision logic (`voi`, `deadline`, `state-machine`, `invalidation`).
  - *Note:* Coverage alone never substitutes for correctness; assertions must verify real mathematical and invariant outcomes.
- [ ] Independent hand-calculated or cross-checked formula verification recorded for at least 3 scenarios (normal, boundary/tie, infeasible/no-safe-option).
- [ ] Zero floating-point drift on currency calculations verified across edge values.
- [ ] Property/boundary tests confirm invariants (e.g., deadline never exceeds inventory coverage; VoI never negative; invalidation never silently reverts an `EXECUTED` decision).

## AI Adapter Gates (Phase 2+)
- [ ] Schema validation rejects malformed, missing-type, or out-of-range AI outputs.
- [ ] Prompt-injection test payloads inside supplier emails/PDFs cannot alter approval status, math inputs silently, or bypass human review.
- [ ] Provider outage/timeout returns explicit recoverable error without fabricating fallback numbers.

## Frontend Gates (Phase 3+)
- [ ] Visual, keyboard, and responsive checks verified via `browser` subagent.
- [ ] WCAG 2.1 AA contrast & focus hygiene checked (no unlabelled controls, Escape closes dialogs).
- [ ] All interactive demo triggers ("Inject Revised Supplier Email", "Approve", "Replay Audit") run real engine logic with zero hardcoded UI outcomes.

## Release / Demo Readiness Gate (Phase 4)
- [ ] Open-source license and dependency attribution notes included in `README.md`.
- [ ] Code review executed (CodeRabbit CLI if installed/authenticated, otherwise documented structured manual review).
- [ ] Dependency audit (`npm audit`) reviewed and critical/high issues addressed or documented.
- [ ] Fresh end-to-end run verified on the exact final commit.
