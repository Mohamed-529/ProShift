# ProofShift — Frontend Architecture (Phase 4)

## Stack & Design System
- **Framework**: Next.js 16 App Router (`src/app/`), React 19, strict TypeScript, Tailwind CSS v4 (`@tailwindcss/postcss`, `src/app/globals.css`), `lucide-react` icons.
- **Typography**: Locally bundled `next/font/google` (`Inter`, `IBM_Plex_Mono`, `Noto_Sans_Tamil`) with `tabular-nums` on all currency, clock, version, and quantity figures.
- **Palette**: Porcelain Industrial (`#F5F6F3` canvas, `#FFFFFF` surface, `#F9FAF8` nav rail, `#075E54` petrol primary, `#C14D17` burnt orange cutoff, `#18794E` emerald verified, `#B4233C` crimson invalidation).

## Directory Layout
- `prototypes/stitch/` — Enhanced standalone HTML prototypes (`01_recovery_desk.html` .. `06_financial_audit.html`) with fixed relative links, `shared.css`, and `shared.js`.
- `src/lib/api/` — Typed `/api/v1` client (`client.ts`, `types.ts`) and `src/lib/format.ts` (INR & countdown display formatting; zero business math duplication).
- `src/hooks/` — `useAuthSession.ts` (HttpOnly cookie session + isolated `ORG-DEMO-*` role handoff) and `useCaseWorkspace.ts` (pure `GET` reads + derived simulation clock).
- `src/components/ui/` — `StatusBadge`, `Drawer`, `ConfirmDialog`, `ToastBanner`, `OdometerNumber`.
- `src/components/layout/` — `AppShell` (`224px` collapsible rail + `60px` top context bar) and `CaseWorkspacePage` (with `ScreenErrorBoundary`).
- `src/components/{recovery,evidence,graph,audit,impact,demo}/` — Production Screen 01–06 views, `AuthAndDemoGate`, and `CreateCaseModal` / `SupplierModal`.
- `src/app/cases/[id]/` — App Router pages for all 6 screens.
