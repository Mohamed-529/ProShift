# ProofShift — Rescue Planner Engine (`Pillar 4`)

## Authoritative Implementation
- Domain Engine: `src/domain/rescue-planner.ts` (`evaluateRescuePlan`)
- Service Layer: `src/backend/services/rescue-service.ts` (`computeRescuePlanForCase`)
- HTTP Endpoint: `GET /api/v1/cases/:id/rescue-plan` (`src/app/api/v1/cases/[id]/rescue-plan/route.ts`)

## Decimal.js Precision & Exact Formulas
All calculations use `Decimal.js` (precision `40`) with zero intermediate rounding (`ROUND_CEIL` for whole units, `ROUND_FLOOR` for full minutes):

- `hourlyBurn = dailyConsumption / 24`
- `coverageHours = availableInventory / hourlyBurn`
- `shortageHours = max(0, revisedArrivalHours - coverageHours)`
- `rawBridgeUnits = ceil((revisedArrivalHours * dailyConsumption) / 24 - availableInventory)`
- `minimumSafeBridgeUnits = ceil(((revisedArrivalHours + safetyBufferHours) * dailyConsumption) / 24 - availableInventory)`
- `balanceUnits = orderQuantity - expeditedUnits` (throws `422 INVALID_EXPEDITE_QUANTITY` if `< 0` or `> orderQuantity` or non-integer)
- Partial shipments (`0 < expeditedUnits < orderQuantity`):
  `timingFlexibilityMinutes = floor((coverageHours + expeditedUnits / hourlyBurn - revisedArrivalHours - safetyBufferHours) * 60)`
- Break-even freight premium per unit:
  `(baselineDowntimeCost - recoveryDowntimeCost - incrementalFixedCosts) / expeditedQuantity`

## Strategy Comparison (Chennai Brake ECU, 172h Revised Arrival)
| Strategy | Expedite | Balance | Downtime | Total Operational Cost | Savings vs Delay |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `ACCEPT_DELAY` | 0 | 5,000 | 52h | ₹58,50,000 | ₹0 |
| `EXPEDITE_ALL` | 5,000 | 0 | 0h | ₹37,50,000 | ₹21,00,000 |
| `MINIMUM_SAFE_BRIDGE` | 2,334 | 2,666 | 0h | ₹34,83,400 | ₹23,66,600 |

## Governance & Read-Only Isolation
- Hypothetical overrides (`overrideExpediteQty`, `expeditePremiumPerUnit`, `expeditedArrivalHours`, `fixedExpediteCost`, `additionalWaitingMinutes`) never mutate MongoDB state and mark `isSimulationOnly: true` (`SIMULATION_ONLY`).
- Enforces `CASE_READ` permission, organization isolation, and Zod schema validation.
