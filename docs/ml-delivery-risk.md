# ProofShift — Calibrated Delivery-Risk Proxy (IMP-4)

## 1. Status: ML Training `BLOCKED` (Inference Pipeline & Safeguards Implemented)
- **Dataset:** DataCo Smart Supply Chain V5 (`CC BY 4.0`, DOI `10.17632/8gx2fvg2k6.5`, `https://data.mendeley.com/datasets/8gx2fvg2k6/5`).
- **Blocker:** `data/DataCoSupplyChainDataset.csv` is not present locally, and the Mendeley V5 public file listing returned no direct CSV download in this environment. Per engineering rules, synthetic weights are **never** deployed or displayed as trained ML.

## 2. Implemented Pure-JSON Runtime (`src/domain/delivery-risk-model.ts`)
- **Zero Heavy Runtimes:** Pure TypeScript inference with Platt calibration (`P(y=1|z) = 1 / (1 + exp(a*z + b))`), feature standardization, and unknown-category fallback.
- **Strict Governance Guards:** Rejects artifacts where `trainedOnRealData !== true`, invalid `schemaVersion`, or invalid pre-decision features, returning `UNSUITABLE` / `SHIPMENT_PROXY_UNAVAILABLE`.
- **Leakage & Split Policy (`scripts/train-delivery-risk.ts`):** Chronological order-grouped split (`60%` Train / `15%` Val / `10%` Platt Calibration / `15%` Untouched Test), excluding post-decision columns (`Late_delivery_risk`, `Days for shipping (real)`, `Delivery Status`, `Order Status`, `shipping date (DateOrders)`).
- **Verification:** `tests/delivery-risk-ml.test.ts` verifies formula parity, bounds `[0, 1]`, unknown-category handling, and `UNSUITABLE` rejection.
