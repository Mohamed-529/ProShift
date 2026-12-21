# ProofShift

**AI Procurement Recovery Engine for Manufacturing**  
*Which missing evidence is worth collecting, how long can we afford to wait, and when should an approved decision be reconsidered?*

Clean-room TypeScript implementation using `Decimal.js`, `Zod`, strict workflow state guards, Value-of-Information (VoI) ranking, dynamic decision deadlines, and evidence-dependency approval invalidation.

## Local Verification Commands
```bash
npm install
npm run typecheck
npm run lint
npm run test:coverage
npm run demo:core
```

## Status
- **Phase 0:** Foundation & S1–S11 specs complete.
- **Phase 1.1:** AI evidence schema, validator, offline extractor, and mocked `@google/genai` adapter verified offline (`GEMINI_API_KEY` required for live Gemini runs).
- **Phase 2:** Deterministic core engine verified (`54` tests passing, `95%+` domain branch coverage).
- **Phase 3–5:** Backend/MongoDB/Auth, Frontend War Room UI, and E2E deployment — not started.

## Attribution & Docs
- See [docs/attribution.md](docs/attribution.md), [docs/ai-validation-report.md](docs/ai-validation-report.md), [docs/core-verification.md](docs/core-verification.md), and [docs/progress.md](docs/progress.md).
- Synthetic operational figures in `demo:core` and `docs/demo-scenarios.json` are clearly labelled demonstration assumptions.
