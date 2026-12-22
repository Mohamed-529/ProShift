# ProofShift — Motion & Interaction Summary (Phase 4.5)

- **Easing & Durations**: `cubic-bezier(0.16, 1, 0.3, 1)` across `150ms` hover/button feedback, `180ms` graph node selection, `240ms` drawer slide-over, `900ms` `requestAnimationFrame` financial odometer, and `1200ms` approval reopening cascade.
- **Reduced Motion & Off-Screen Pause**: `prefers-reduced-motion` disables CSS keyframes and short-circuits JS animations; `document.visibilitychange` pauses pulse/marching animations when hidden.

## Per-Screen Interaction Triggers
1. **01 Recovery Desk**: Live SLA pulse dot; `150ms` supplier row hover with `translateX(4px -> 0)` action reveal; mobile expandable supplier cards; Add/Edit supplier modal; Run Analysis trigger.
2. **02 Evidence Priority**: `50ms` staggered VoI reveal; expandable calculation breakdown; `Request Evidence` drawer (`Missing -> Drafting -> Draft ready -> Copied`, EN/TA toggle, `DRAFT_ONLY`).
3. **03 Approval & Graph**: 2.5D SVG dependency graph with hover preview, click lock, orthogonal `ps-marching-edge` connectors, `0.35` dimming of unrelated nodes, pan/zoom/fit/reset, accessible list toggle, Node Inspector drawer, and Manager/Quality Lead approval dialog (`expectedVersion` + idempotency key).
4. **04 Email & Review Hold**: Zero-ERP email paste / TXT-PDF-CSV upload / `Simulate Late Email`; bidirectional hover/click sync highlighting & scrolling to `sourceExcerpt`; Quality Lead Verify/Reject confirmation with `260ms` verification stamp.
5. **05 Approval Reopening**: `1200ms` 6-step cascade (`96h` superseded -> `168h` verified -> `98h -> 170h` -> `0h -> 50h` -> `INVALIDATED_REOPENED`); presentation-only `Replay Automation Sequence` (zero API writes).
6. **06 Impact & Audit**: `900ms` `OdometerNumber` for `₹25,00,000` & `50 hours`; 3 separated projections; crimson-hatched `50h` exposure bar; Reanalyze / Fresh Approval / Simulate Execution loop; expandable snapshot history; `ps-reveal-item` audit timeline.
