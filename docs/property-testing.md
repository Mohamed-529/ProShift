# ProofShift — Property-Based Testing & Independent Oracle

## Verification Suite
- Test file: `tests/phase-4-6-property-oracle.test.ts`
- Proof artifact: `src/lib/property-proof.json`
- Seed: `20261221` (deterministic `fast-check` run)
- Randomized scenarios verified: `1,000`
- Exhaustive small-instance oracle checks: `21`
- Invariants verified: `16`

## 16 Verified Invariants
1. Allocation sum conservation (`expeditedUnits + balanceUnits === orderQuantity`)
2. Non-negative physical stock across all shipment timeline intervals
3. Monotonicity of `minimumSafeBridgeUnits` with respect to `safetyBufferHours`
4. Monotonicity of `totalOperationalCost` with respect to `expeditePremiumPerUnit`
5. Timely allocation (`expeditedUnits >= minimumSafeBridgeUnits` yields `0` residual downtime)
6. No double-counting of base procurement cost (`baseProcurementCost === orderQuantity * baseUnitPrice`)
7. Exact algebraic agreement with independent `BigInt` rational oracle (`100%` match across all 1,000 scenarios)
8. Break-even freight premium accuracy (`breakEven * expeditedUnits` covers net avoided downtime)
9. Two-decimal floor non-loss premium guarantee (`floor(breakEven, 2) * expeditedUnits <= netDowntimeAvoided`)
10. Partial shipment `timingFlexibilityMinutes` defined iff `0 < expeditedUnits < orderQuantity`
11. Out-of-range or fractional expedite quantity rejection (`DomainError: INVALID_EXPEDITE_QUANTITY`)
12. Idempotency of `evaluateRescuePlan` (identical inputs produce identical outputs)
13. Empty schedule omission in `buildRecoveryPackDocument`
14. Canonical JSON + SHA-256 digest determinism and tamper sensitivity
15. Stale/superseded approval and `REVIEW_HOLD_CONTRADICTION` blocking for non-simulation recovery packs
16. Read-only isolation of hypothetical rescue plan evaluations
