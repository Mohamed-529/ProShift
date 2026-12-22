# ProofShift — Cinematic & Third-Party Asset Attribution

- **THE RECOVERY CORRIDOR (3D Scene)** (`src/components/home/RecoveryCorridorCanvas.tsx`): 100% original procedural Three.js geometry (`three` MIT License) built in-house for ProofShift. Zero external 3D models, textures, or runtime CDN assets.
- **25-Second Cinematic Journey** (`src/components/home/CinematicJourneyModal.tsx`): Original 5-scene camera choreography (`requestAnimationFrame`) with `Skip intro`, `Pause/Resume`, `Replay`, `Escape`, keyboard scene steppers, muted-by-default audio toggle, and `prefers-reduced-motion` + WebGL fallback (`RecoveryCorridorFallback` SVG).
- **Embedded PDF Fonts**: `@fontsource/noto-sans` and `@fontsource/noto-sans-tamil` (SIL Open Font License 1.1) rendered via `pdf-lib` + `@pdf-lib/fontkit` + `regenerator-runtime` (MIT License).
- **UI Icons & Design System**: `lucide-react` (ISC License) + Porcelain Industrial tokens (`#F5F6F3`, `#FFFFFF`, `#075E54`, `#172521`, `#C7CECA`, `#C14D17`, `#18794E`, `#B4233C`).
