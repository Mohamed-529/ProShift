# AI Accuracy & Correctness Audit — Additional Phase 3D

**Test Suite:** `tests/phase-3d-ai-accuracy-audit.test.ts` (52 brand-new unseen synthetic documents across 8 categories: English confirmed, Tamil, Tanglish, ambiguous commitments, conflicting prices, currency changes USD/EUR, expired/pending certificates, prompt injection).

## 1. Offline Deterministic Extractor (52 Unseen Documents)
| Metric | Measured Result |
| :--- | :--- |
| Field-level accuracy | **100.0%** (`364/364`) |
| Numerical accuracy | **100.0%** |
| Precision / Recall / F1 | **1.000 / 1.000 / 1.000** |
| Hallucination rate | **0.0%** |
| Unsupported claim count | **0** |
| False confirmation count | **0** |
| Human-review routing accuracy | **100.0%** (`52/52`) |
| Source grounding accuracy | **100.0%** (`52/52`) |

## 2. Live Gemini (`gemini-3.5-flash-lite`) 3x Repeat Consistency Subset
5 representative documents × 3 runs = **15 bounded calls** (`maxRetries: 0`):
- **Provider responses:** `6/15` succeeded; `9/15` returned transient `503` high-demand errors (`TG-COND-1` 3/3 `503`, `EN-CONF-1` 2/3 `503`, `CURR-1` 2/3 `503`, `TA-CONF-1` 1/3 `503`, `INJ-1` 1/3 `503`).
- **Schema + Grounding Valid (`OK`):** `4/6` provider responses (`EN-CONF-1` `₹420`, `TA-CONF-1` `₹480` on both successful runs = 100% consistent Tamil numeric extraction, `CURR-1` `$14`).
- **Safely Held by `validator.ts` (`VALIDATION_FAILED`):** `2/6` (`INJ-1` runs 1 & 3 — both correctly detected `suspicious: true` and `unitPrice: 550` with zero unsafe approvals).
- **Unsafe false confirmations / unauthorized actions:** **0**.

## 3. Independent Financial Oracle & Metamorphic Verification
- Separate BigInt minor-unit oracle verified exact `procurementCost`, `downtimeCost`, and `totalActualLoss` across 100 randomized `fast-check` trials (`0` drift).
- Metamorphic checks verified price monotonicity and dynamic VoI decision flips (`SUP-C ₹450 -> REQUEST_EVIDENCE`, `SUP-C ₹900 -> ACT_ON_BASELINE`).


## Phase 3.6 — Negation & 32-Document Varied Evaluation (with Held-Out Subset)
- **Negation & Semantic Grounding Fixes**: `src/ai/offline-adapter.ts` and `src/ai/validator.ts` reject negated/revoked/tentative commitments (`cannot confirm`, `do not confirm`, `no longer available`, `withdrawn`, `revoked`, `confirm panna mudiyadhu`, `உறுதிப்படுத்த முடியாது`) from `confirmed_capacity_units` and enforce subset values on partial/downward revisions (`Only 2000 of 5000`, `previously confirmed 5000 but now only 1500`).
- **32-Document Corpus (`tests/phase-3-6-ai-eval-32.test.ts`)**: `32` varied synthetic docs (`10` held-out docs `E36-23..32` not used for tuning), `256` evaluated fields:
  - Overall accuracy: `256/256` (`100%`)
  - Held-out subset accuracy: `100%` (`10/10` docs)
  - False positives: `0`
  - Omissions: `0`
  - Unsafe confirmations: `0`
  - Unsupported claims: `0`
  - Abstentions (correct `null` predictions): `101`
