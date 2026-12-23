# AGENTS.md — ProofShift Engineering Contract

**Project:** ProofShift — AI Procurement Recovery Engine for Manufacturing  
**Core Identity:** *Which missing evidence is worth collecting, how long can we afford to wait, and when should an approved decision be reconsidered?*  
**Build Type:** Original TypeScript / Next.js implementation.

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
12. **Original Implementation & Attribution:** Maintain original code and accurate license notices (`docs/attribution.md`).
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

## Permanent Git Workflow (Single `main` Branch)
- Use `main` branch only — no additional branches or PRs.
- Pull latest `main` before starting every task.
- Fetch and reconcile remote changes before pushing.
- Preserve other agents' work; never overwrite unrelated files.
- Never force push.
- Stop on ambiguous conflicts.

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
- Acceptance criteria: [docs/acceptance-criteria.md](docs/acceptance-criteria.md)
- Attribution: [docs/attribution.md](docs/attribution.md)
- Implementation plan: [docs/implementation-plan.md](docs/implementation-plan.md)
- Progress tracker: [docs/progress.md](docs/progress.md)
- Standards / Gates / Testing / Security: [docs/engineering-standards.md](docs/engineering-standards.md), [docs/quality-gates.md](docs/quality-gates.md), [docs/testing-strategy.md](docs/testing-strategy.md), [docs/security-checklist.md](docs/security-checklist.md)

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## PROOFSHIFT — PERMANENT FINAL ENGINEERING RULES

Project: Mohamed-529/ProShift  
Branch: `main`  
Mode: Autonomous, evidence-first, minimum tokens.

1. Never trust previous agent summaries, PASS labels or documentation without inspecting actual implementation and runtime evidence.
2. Never declare completion solely because commands exit 0.
3. Every claimed capability requires: Requirement -> implementation -> executable test -> independent expected result -> actual result -> evidence.
4. Never weaken assertions, silently skip tests, remove difficult cases, hardcode results, inflate metrics or change expected values merely to obtain PASS.
5. Never mark controls PASSED from discovery, visibility, navigation inventory or unrelated actions.
6. Every interactive control requires actual interaction and intended outcome assertion. Permission restrictions require explicit RBAC verification.
7. Distinguish: `IMPLEMENTED` / `VERIFIED` / `FAILED` / `BLOCKED` / `UNTESTED` / `SIMULATED` / `EXTERNAL-DEPENDENCY`.
8. Mathematical verification must use independent reference calculations, boundary tests, negative tests and counterexamples. Never use production functions to generate their own expected answers.
9. Preserve existing five pillars, routes, design system, guided demo, strict human approval, tenant isolation and simulation-only procurement.
10. Never represent synthetic benchmarks as customer results, shipment proxies as automotive supplier accuracy, sandbox dispatch as real ERP execution, or illustrative simulations as empirical forecasts.
11. Test production builds using `next build` + `next start` and actual Playwright. Development-mode success is insufficient.
12. Fresh-clone verification must use committed files only, clean dependencies and securely injected required environment variables.
13. Preserve >=95% domain/AI and >=90% backend branch coverage. Never exclude difficult files to increase coverage.
14. Never commit credentials, raw datasets, private documents, database exports, `node_modules`, temporary artifacts or local environment files.
15. Never modify unrelated features, rewrite working architecture or introduce unnecessary dependencies.
16. Inspect Git diff before committing. Push only verified changes to `main`. Never force-push or discard existing work.
17. External services must fail safely. Never bypass validation when Gemini, MongoDB or webhook services fail.
18. If blocked, continue independent work and explicitly report remaining blockers. Never fabricate closure.
19. Token discipline: Reuse existing artifacts. Targeted file reads, filtered logs, concise progress, no repeated explanations, no unnecessary research or large outputs.
20. Final reports <=180 words with actual measured counts, failures, skips, blockers and remote SHA.
21. Whenever features, architecture, routes, screens, or verification metrics are added or modified, update `README.md` in the same change so it accurately reflects the current repository state.
