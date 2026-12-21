# Skill Allocation — ProofShift

Load **only** the skills required for the active development phase. Never load all skills simultaneously.

| Phase | Active Skills / Subagents | Purpose | Do NOT Load |
| :--- | :--- | :--- | :--- |
| **Phase 0: Audit & Setup** | Manual discovery (complete) | Inventory skills, tools, quality gates | `invideo/*`, `mobbin/*`, `native_swarm*` |
| **Phase 1: Domain Engine (Math + State Machine)** | *Manual TDD discipline* (no dedicated TDD skill installed; enforce via `docs/testing-strategy.md`) | VoI, Decision Deadline, Dependency Graph, Invalidation | `anti-slop-ui-registry`, `mobbin/*`, `invideo/*` |
| **Phase 2: AI Intake & API Adapters** | *Manual schema/security checklist* (`docs/security-checklist.md`) | Structured extraction, prompt injection defenses, retries | `anti-slop-ui-registry`, `mobbin/*`, `invideo/*` |
| **Phase 3: Frontend War Room UI** | `anti-slop-ui-registry` (global); optional `mobbin` (`best-practices` -> `search`/`redesign-screen`) | Vetted React components, WCAG 2.1 AA, zero AI-slop UI | `invideo/*`, `native_swarm*` |
| **Phase 4: Review, Security & Verification** | `code-review` plugin skill (once CodeRabbit CLI is installed/auth'd); `coderabbit-secure` (if hosted MCP connected); `browser` subagent for UI/E2E verification | Code review, security triage, visual/functional E2E verification | `invideo/*`, `native_swarm*` |
| **Phase 5: Demo Video (Optional Post-MVP)** | `invideo` (only if user explicitly wants a produced demo video) | Demo video editing/captioning | Engineering/UI skills |

## Installed Skills Explicitly Excluded (Noise / Redundancy Prevention)
- `invideo/*` (11 skills): Media/video production only — irrelevant during engineering.
- `native_swarm*`, `swarm_monitor`, `swarm_narrator`, `swarm_pane`: Expensive multi-agent orchestration — unnecessary for a focused 4-day single-engineer MVP.
- `theme`, `automation`, `conversations`, `plugin`, `migrate-*`, `agy-customizations`, `antigravity_guide`: Environment/meta utilities — not needed for product build.
- `autofix` (CodeRabbit PR threads): Only relevant once a GitHub repo + open PR with CodeRabbit bot reviews exist.
