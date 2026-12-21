# AGENTS.md — ProofShift Engineering Contract

**Project:** ProofShift — AI Procurement Recovery Engine for Manufacturing  
**Core Identity:** *Which missing evidence is worth collecting, how long can we afford to wait, and when should an approved decision be reconsidered?*  
**Build Type:** Clean-room implementation. `references/aegisflow-main/` is strictly read-only reference material (excluded from Git).

## Mandatory Engineering Rules
1. **Test-First Core Logic:** Write failing automated tests before implementing any deterministic engine logic (`test-driven-development`).
2. **No Hardcoded Outcomes:** Never hardcode expected business results or supplier rankings. Demo scenarios flow through the same engine functions as real uploads.
3. **Zero AI-Fabricated Math:** AI extracts structured fields with source citations and drafts text; deterministic TypeScript (`Decimal.js`) performs all currency, lead-time, VoI, and deadline math.
4. **No Silent Failures:** Never swallow exceptions. Fail explicitly with typed errors and structured recovery paths.
5. **Preserve Valid Tests:** Never weaken or modify a correct test merely to make it pass.
6. **Security Gates Stay On:** Never disable validation, linting, type checks, or security checks to unblock builds.
7. **Execution Evidence Required:** Never claim completion without fresh command output (`verification-before-completion`).
8. **Honest Labeling:** Never present mock/simulated integrations as live services.
9. **Secret Hygiene:** Never commit, log, or expose API keys, tokens, or `.env*` contents.
10. **Minimal Architecture:** Modular monolith; no unnecessary microservices, Python backends, or extra AI agents.
11. **Correctness Before Polish:** Never prioritize UI polish over deterministic math accuracy, state-machine integrity, or security.
12. **Original Implementation & Attribution:** Maintain clean-room code and accurate license notices (`docs/attribution.md`).
13. **Systematic Debugging:** Trace root causes before patching (`systematic-debugging`).

## Permanent Token Efficiency Rules
- Minimize input and output token consumption; read only task-relevant files and sections.
- Never repeatedly read unchanged files; use targeted searches before reading full files.
- Load only relevant skills for the current phase; avoid unnecessary screenshots, browser exploration, and swarms.
- Do not repeat documented requirements or print full source files, logs, or docs in chat.
- Store detailed findings in `docs/`; maintain compact `docs/progress.md` after every phase.
- Reuse verified findings unless underlying files change; investigate failures with targeted diagnostics.
- Avoid unnecessary dependency installs and duplicate docs.
- Keep intermediate updates under 30 words and final phase summaries under 150 words.
- Report only meaningful results, failures, and blockers.
- Never compromise testing, security, correctness, verification, or implementation quality to save tokens.

## Phase Completion Format
```text
Phase:
Status: PASS / CONDITIONAL PASS / FAIL
Completed:
Verification:
Blockers:
Next:
```

## Project-Level Installed Skills (`.agents/skills/`)
- `test-driven-development` (`obra/superpowers`, MIT)
- `systematic-debugging` (`obra/superpowers`, MIT)
- `verification-before-completion` (`obra/superpowers`, MIT)
- `writing-plans` (`obra/superpowers`, MIT)
- `requesting-code-review` (`obra/superpowers`, MIT)
- `webapp-testing` (`anthropics/skills`, Apache-2.0 root)
- `react-best-practices` (`vercel-labs/agent-skills`, MIT)

Global skills preserved: `anti-slop-ui-registry` (Phase 4 UI only), `coderabbit` plugin skills (review/security).

## Documentation Map
- Specs & math: [docs/spec.md](docs/spec.md)
- Architecture, DB & APIs: [docs/architecture.md](docs/architecture.md)
- Demo scenarios: [docs/demo-scenarios.json](docs/demo-scenarios.json)
- Reference audit: [docs/reference-audit.md](docs/reference-audit.md)
- Acceptance criteria: [docs/acceptance-criteria.md](docs/acceptance-criteria.md)
- Attribution: [docs/attribution.md](docs/attribution.md)
- Implementation plan: [docs/implementation-plan.md](docs/implementation-plan.md)
- Progress tracker: [docs/progress.md](docs/progress.md)
- Standards / Gates / Testing / Security: [docs/engineering-standards.md](docs/engineering-standards.md), [docs/quality-gates.md](docs/quality-gates.md), [docs/testing-strategy.md](docs/testing-strategy.md), [docs/security-checklist.md](docs/security-checklist.md)
