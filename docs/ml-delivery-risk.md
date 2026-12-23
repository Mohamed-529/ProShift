# ProofShift — IMP-4: Historical Delivery-Risk Model Card (DataCo V5)

## Dataset & Provenance
- **Dataset:** DataCo Smart Supply Chain Dataset V5 ([Mendeley Data](https://data.mendeley.com/datasets/8gx2fvg2k6/5), DOI: `10.17632/8gx2fvg2k6.5`, CC BY 4.0).
- **Local File:** `data/DataCoSupplyChainDataset.csv` (gitignored, Latin-1 encoded, SHA-256 `fa6d022ed437155e1a2f0378710602848703c8a7f203f7ff5d77805bf8480aa6`).
- **Target:** `P(actual_shipping_days <= scheduled_shipping_days)` at order decision time.

## Dynamic Data Preparation (`scripts/train_delivery_risk.py`)
- **Raw rows:** `180,519` (`53` columns, `336,209` missing cell values).
- **Unique `Order Id`s:** `65,752` (`114,767` repeated line-item rows).
- **Excluded (`Shipping canceled` / `CANCELED` / `SUSPECTED_FRAUD`):** `7,754` rows.
- **Eligible Order-Level Units:** `62,897` orders (`2015-01-01 00:00:00` to `2018-01-31 23:38:00`, overall on-time rate `42.69%`).
- **Chronological Order-Grouped Partitions (with Outcome-Maturity Purging):**
  - Train: `37,531` (`2015-01-01 00:00:00` to `2016-11-20 08:19:00`, `maxOutcomeDt: 2016-11-21 11:18:00`, `207` boundary orders purged).
  - Validation: `9,245` (`2016-11-21 11:38:00` to `2017-05-12 09:18:00`, `maxOutcomeDt: 2017-05-12 10:42:00`, `189` boundary orders purged).
  - Calibration: `6,095` (`2017-05-12 10:42:00` to `2017-09-04 12:07:00`, `maxOutcomeDt: 2017-09-05 13:21:00`, `195` boundary orders purged).
  - Untouched Test: `9,435` (`2017-09-05 13:41:00` onward, `0` Order Id overlap).
- **Leakage Controls:** Excluded `Late_delivery_risk`, `Days for shipping (real)`, `Delivery Status`, `Order Status`, `shipping date (DateOrders)`, profit/margin post-outcome columns, and all PII (`Customer Email`, names, passwords, addresses).

## Validation Model Comparison & Selected Winner
| Model | Val ROC-AUC | Val PR-AUC | Val Brier | Val LogLoss | Val ECE |
| :--- | ---: | ---: | ---: | ---: | ---: |
| **`HISTORICAL_RATE_BASELINE`** (Winner) | **0.740426** | **0.598312** | **0.188276** | **0.540121** | **0.009427** |
| `L2_LOGISTIC_REGRESSION` | 0.735122 | 0.593421 | 0.189339 | 0.541290 | 0.016805 |
| `RANDOM_FOREST` | 0.736586 | 0.592339 | 0.189346 | 0.544145 | 0.017290 |
| `XGBOOST_DEPTH_BOUNDED` | — | — | > 0.188276 | — | — |

- **Untouched Test Evaluation (`n = 9,435`):** `ROC-AUC = 0.746976`, `PR-AUC = 0.602734`, `Brier = 0.188117`, `LogLoss = 0.537353`, `ECE = 0.005247` (before Platt) / `0.006975` (after Platt). Note: this holdout partition was previously evaluated prior to adding boundary purging (`0.188093` -> `0.188117`), and no hyperparameters were tuned on test outcomes.
- **Measured Inference Latency (`n = 9,435`, `2` warmup + `15` timed runs, `Python 3.14.5`, `win32`):**
  - Python (`perf_counter_ns`): batch median `84.7207ms` (P95 `241.638ms`), per-order median `0.008979ms` (P95 `0.025611ms`).
  - TypeScript (`performance.now()`): batch median `29.2105ms` (P95 `39.4549ms`), per-order median `0.003096ms`.
- **Cross-Runtime Parity (`tests/delivery-risk-ml.test.ts`):** `25/25` unseen test golden fixtures verified `<= 1e-6` difference between Python and TypeScript (`src/domain/delivery-risk-model.ts` + `src/domain/models/delivery-risk-weights.json`, `12,116` bytes).
- **Reproducibility:** `npx tsx scripts/train-delivery-risk.ts` (uses isolated `.venv-ml`).
- **Scope & Limitations:** *"Historical Shipment-Level Risk Proxy — DataCo V5. Automotive supplier OTIF requires buyer ERP/ASN data."* Advisory only; never overrides approvals, verified evidence, or `Decimal.js` solver math.
