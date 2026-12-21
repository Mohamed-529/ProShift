# Product & Mathematical Specification — ProofShift

**Product:** ProofShift — AI Procurement Recovery Engine for Manufacturing  
**Target Users:** Manufacturing procurement managers, supply chain analysts, automotive quality teams.  
**Honest Differentiation Statement:** While commercial tools individually offer risk alerts, bid validation, supplier follow-up, or approval restarts, ProofShift integrates **Value of Information (VoI) evidence ranking**, **dynamic stockout decision deadlines**, and **evidence-dependency approval invalidation** into one auditable recovery engine. No claim of worldwide uniqueness is made.

## 1. Core Product Questions
1. **Which missing supplier evidence is worth collecting?**
2. **How long can we safely wait for that evidence?**
3. **When should an approved decision be reconsidered?**

## 2. Core Differentiators
1. Zero-ERP email, PDF, and CSV intake
2. Value of Information (VoI) engine
3. Dynamic decision deadline engine
4. Targeted supplier evidence request generation (AI-drafted, human-approved)
5. Evidence-dependent approval invalidation & materiality check
6. Recovery cost & production impact simulation
7. Human-governed reapproval with authenticated identity
8. Traceable evidence & immutable decision history

## 3. Mathematical Specification (Decimal.js, zero IEEE-754 drift)

All monetary math uses `Decimal.js` rounded half-up to 2 decimal places (`INR` / currency unit). Probabilities must satisfy `0 <= p <= 1` and sum to `1 ± 1e-6`. Missing inputs return `insufficient_evidence` — never fabricated numbers.

### 3.1 Inventory Coverage
```text
hourlyConsumption = dailyConsumption / operatingHoursPerDay   // 24h continuous model
coverageHours     = availableInventory / hourlyConsumption
stockoutTimestamp = incidentTimestamp + coverageHours
```
For Chennai ECU-BRK-884 (`inv = 5,000`, `daily = 1,000`, `24h`): `hourlyConsumption = 41.6667 units/hr`, `coverageHours = 120 hours`.

### 3.2 Dynamic Decision Deadline
```text
latestSafeDecisionTimestamp =
  stockoutTimestamp
  - fallbackDeliveryHours
  - approvalDurationHours
  - safetyBufferHours

remainingDecisionHours = latestSafeDecisionTimestamp - currentTimestamp
```
Baseline with verified Supplier B (`96h`), approval (`2h`), buffer (`4h`):
`120 - 96 - 2 - 4 = 18 hours`.
- If `remainingDecisionHours < 0`: status is `DEADLINE_EXPIRED` (escalate immediately).
- If no verified fallback exists: status is `NO_FEASIBLE_FALLBACK` (deadline cannot guarantee zero downtime; escalate for emergency override).

### 3.3 Net Value of Information (VoI)
Let `A` be the set of currently feasible (verified & eligible) actions.
```text
baselineLoss = min_{a in A} ExpectedLoss(a)

postEvidenceOptimalLoss =
  sum_k P(outcome_k) * min_{a in A_k} ExpectedLoss(a | outcome_k, elapsed = t_response)

incrementalWaitingCost =
  max(0, ExpectedLoss(fallback | ordered at t_response) - ExpectedLoss(fallback | ordered at t_now))

netVoI =
  baselineLoss
  - postEvidenceOptimalLoss
  - evidenceAcquisitionCost
  - incrementalWaitingCost
```
- **No double-counting:** `incrementalWaitingCost` captures *only* the additional loss caused by delaying commitment from `t_now` to `t_response` (0 if `t_response <= remainingDecisionHours` and fallback stays on schedule).
- **Outcomes covered:**
  - `positive`: `netVoI > 0` and feasible within deadline -> recommend requesting evidence.
  - `negative`: `netVoI <= 0` -> do **not** wait; act on feasible baseline.
  - `inconclusive`: evidence resolves to unverified/ambiguous -> falls back to `A`, paying `evidenceAcquisitionCost` + any `incrementalWaitingCost`.
  - `no_response`: deadline hit before reply -> auto-escalate verified fallback for human approval.

### 3.4 Recovery Simulation
For any supplier `s` ordered at elapsed time `elapsedHours`:
```text
arrivalHours     = elapsedHours + approvalDurationHours + s.deliveryHours   // approval=0 if already approved
delayHours       = max(0, arrivalHours - coverageHours)
downtimeHours    = delayHours
shortageUnits    = min(requiredQty, floor(downtimeHours * hourlyConsumption)) // explicit integer units
procurementCost  = requiredQty * s.unitPrice
expeditingCost   = s.expeditingCost (default 0)
operationalLoss  = downtimeHours * downtimeCostPerHour
totalActualLoss  = procurementCost + expeditingCost + operationalLoss
revenueExposure  = shortageUnits * revenuePerUnit   // REPORTED SEPARATELY — NEVER summed into totalActualLoss
```

### 3.5 Evidence Prioritization
Rank candidate evidence requests dynamically (never hardcoded):
1. Filter by `responseHours <= remainingDecisionHours` (mark late ones `INFEASIBLE_IN_WINDOW`).
2. Sort feasible requests by `netVoI` descending; tie-break by shorter `responseHours`, then lower `evidenceAcquisitionCost`.
3. Recommend `REQUEST_EVIDENCE` iff top feasible `netVoI > 0`; else `ACT_ON_BASELINE`.

## 4. Evidence Governance Model
Statuses: `VERIFIED | UNVERIFIED | CONFLICT | MISSING | EXPIRED | SUPERSEDED`.

Required fields per Evidence Record:
`id`, `caseId`, `supplierId`, `componentId`, `claimType`, `extractedValue`, `unit`, `sourceDocumentId`, `sourceExcerpt`, `sourceTimestamp`, `verificationMethod`, `confidence` (`0..1`), `status`, `version`, `supersedesId?`, `expiresAt?`, `contentHash`, `isSyntheticAssumption`, `dependentDecisionIds[]`.

## 5. Workflow State Machine (10 States)
| From State | Allowed Next States | Actor |
| :--- | :--- | :--- |
| `CREATED` | `INVESTIGATING` | SYSTEM / HUMAN |
| `INVESTIGATING` | `EVIDENCE_PENDING`, `RECOMMENDATION_READY`, `ESCALATED` | SYSTEM |
| `EVIDENCE_PENDING` | `RECOMMENDATION_READY`, `INVESTIGATING`, `ESCALATED` | SYSTEM / HUMAN |
| `RECOMMENDATION_READY` | `HUMAN_REVIEW`, `EVIDENCE_PENDING`, `ESCALATED` | SYSTEM / HUMAN |
| `HUMAN_REVIEW` | `APPROVED`, `REJECTED`, `EVIDENCE_PENDING`, `ESCALATED` | **HUMAN only** |
| `APPROVED` | `EXECUTED`, `INVALIDATED_REOPENED`, `ESCALATED` | HUMAN (`EXECUTED`), SYSTEM (material change) |
| `INVALIDATED_REOPENED` | `INVESTIGATING`, `RECOMMENDATION_READY`, `ESCALATED` | SYSTEM |
| `REJECTED` | `INVESTIGATING` | HUMAN |
| `EXECUTED` | `ESCALATED` *(never silently reverted)* | SYSTEM / HUMAN |
| `ESCALATED` | `HUMAN_REVIEW`, `REJECTED`, `EXECUTED` | **HUMAN only** |

**Material Evidence Change Protocol:**
1. Identify decisions depending on the updated supplier/component claim.
2. Compare new evidence value/status against immutable approval snapshot.
3. Evaluate materiality (e.g., delivery delay shifts past threshold, price delta > threshold, compliance revoked, capacity shortfall).
4. Unrelated evidence -> log only, no invalidation.
5. Duplicate event (matching `idempotencyKey` / `contentHash`) -> no-op, return existing state.
6. Unexecuted `APPROVED` affected -> transition to `INVALIDATED_REOPENED`, recalculate recovery impact, request fresh human authorization.
7. `EXECUTED` affected -> preserve contract record, transition to `ESCALATED` for urgent human review.

## 6. AI & Responsible Use Boundaries
- **AI handles:** structured claim extraction, email/PDF parsing, potential contradiction flagging, targeted clarification email drafting, plain-language explanation of deterministic results.
- **Deterministic backend handles:** all math, eligibility, risk/VoI ranking, deadline clock, authorization, invalidation, workflow transitions.
- **Prohibitions:** AI never approves, signs, executes POs, or invents missing numbers. All uploaded docs are treated as **untrusted data**.

## 7. AI Extraction JSON Schema (Zod Contract)
```json
{
  "type": "object",
  "required": ["supplierName", "documentType", "claims", "uncertainties", "injectionDetected"],
  "additionalProperties": false,
  "properties": {
    "supplierName": { "type": "string" },
    "documentType": { "type": "string", "enum": ["QUOTATION", "EMAIL", "CERTIFICATE", "CAPACITY_LETTER", "CSV_ROW", "UNKNOWN"] },
    "claims": {
      "type": "array",
      "items": {
        "type": "object",
        "required": ["field", "value", "unit", "sourceExcerpt", "confidence"],
        "additionalProperties": false,
        "properties": {
          "field": { "type": "string", "enum": ["unitPrice", "deliveryHours", "capacityUnits", "qualityCert", "validityDate", "other"] },
          "value": { "type": ["string", "number", "boolean", "null"] },
          "unit": { "type": ["string", "null"] },
          "sourceExcerpt": { "type": "string" },
          "confidence": { "type": "number", "minimum": 0, "maximum": 1 }
        }
      }
    },
    "uncertainties": { "type": "array", "items": { "type": "string" } },
    "injectionDetected": { "type": "boolean" }
  }
}
```
