#!/usr/bin/env python3
"""
ProofShift IMP-4 — Reproducible Offline Historical Delivery-Risk Trainer
Dataset: DataCo Smart Supply Chain Dataset V5 (DOI: 10.17632/8gx2fvg2k6.5)
Target: P(actual_shipping_days <= scheduled_shipping_days) at order decision time.
"""

from __future__ import annotations

import hashlib
import json
import math
import os
import sys
import time
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    average_precision_score,
    brier_score_loss,
    confusion_matrix,
    f1_score,
    log_loss,
    precision_score,
    recall_score,
    roc_auc_score,
)
from sklearn.preprocessing import OneHotEncoder, StandardScaler
from xgboost import XGBClassifier

ROOT = Path(__file__).resolve().parent.parent
CSV_PATH = ROOT / "data" / "DataCoSupplyChainDataset.csv"
OUT_MODEL_PATH = ROOT / "src" / "domain" / "models" / "delivery-risk-weights.json"
OUT_REPORT_PATH = ROOT / "artifacts" / "ml-training-report.json"
OUT_GOLDEN_PATH = ROOT / "artifacts" / "ml-golden-fixtures.json"
OUT_HOLDOUT_PATH = ROOT / "artifacts" / "ml-holdout-9435.json"
OUT_FIXTURE_GOLDEN_PATH = ROOT / "tests" / "fixtures" / "ml" / "golden-fixtures.json"
OUT_FIXTURE_META_PATH = ROOT / "tests" / "fixtures" / "ml" / "training-metadata.json"

NUMERIC_FEATURES = ["scheduled_shipping_days", "order_item_quantity", "order_line_count", "order_month", "order_dow"]
CATEGORICAL_FEATURES = ["shipping_mode", "order_region", "market", "category_name", "customer_segment"]


def compute_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def expected_calibration_error(y_true: np.ndarray, y_prob: np.ndarray, n_bins: int = 10) -> tuple[float, list[dict[str, Any]]]:
    bins = np.linspace(0.0, 1.0, n_bins + 1)
    ece = 0.0
    curve: list[dict[str, Any]] = []
    n = len(y_true)
    for i in range(n_bins):
        lo, hi = float(bins[i]), float(bins[i + 1])
        mask = (y_prob >= lo) & (y_prob <= hi if i == n_bins - 1 else y_prob < hi)
        cnt = int(np.sum(mask))
        if cnt > 0:
            avg_p = float(np.mean(y_prob[mask]))
            avg_y = float(np.mean(y_true[mask]))
            ece += (cnt / n) * abs(avg_p - avg_y)
            curve.append({"bin": f"{lo:.1f}-{hi:.1f}", "count": cnt, "meanPred": round(avg_p, 4), "empiricalRate": round(avg_y, 4)})
    return float(ece), curve


def eval_metrics(y_true: np.ndarray, y_prob: np.ndarray) -> dict[str, Any]:
    p_clip = np.clip(y_prob, 1e-7, 1.0 - 1e-7)
    y_pred = (p_clip >= 0.5).astype(int)
    ece, curve = expected_calibration_error(y_true, p_clip)
    tn, fp, fn, tp = confusion_matrix(y_true, y_pred, labels=[0, 1]).ravel()
    return {
        "rocAuc": round(float(roc_auc_score(y_true, p_clip)), 6),
        "prAuc": round(float(average_precision_score(y_true, p_clip)), 6),
        "brierScore": round(float(brier_score_loss(y_true, p_clip)), 6),
        "logLoss": round(float(log_loss(y_true, p_clip, labels=[0, 1])), 6),
        "ece": round(ece, 6),
        "precision": round(float(precision_score(y_true, y_pred, zero_division=0)), 6),
        "recall": round(float(recall_score(y_true, y_pred, zero_division=0)), 6),
        "f1": round(float(f1_score(y_true, y_pred, zero_division=0)), 6),
        "confusionMatrix": {"tn": int(tn), "fp": int(fp), "fn": int(fn), "tp": int(tp)},
        "reliabilityCurve": curve,
    }


def logit_arr(p: np.ndarray) -> np.ndarray:
    pc = np.clip(p, 1e-6, 1.0 - 1e-6)
    return np.log(pc / (1.0 - pc))


def fit_platt(y_cal: np.ndarray, raw_probs_cal: np.ndarray) -> tuple[float, float]:
    lr = LogisticRegression(C=1e6, solver="lbfgs", max_iter=500, random_state=42)
    logits = logit_arr(raw_probs_cal).reshape(-1, 1)
    lr.fit(logits, y_cal)
    return float(lr.coef_[0][0]), float(lr.intercept_[0])


def apply_platt(raw_probs: np.ndarray, a: float, b: float) -> np.ndarray:
    z = np.clip(a * logit_arr(raw_probs) + b, -35.0, 35.0)
    return 1.0 / (1.0 + np.exp(-z))


def extract_xgb_trees(booster_json: dict[str, Any], feature_names: list[str]) -> dict[str, Any]:
    learner = booster_json["learner"]
    base_score_raw = learner["learner_model_param"]["base_score"]
    if isinstance(base_score_raw, str) and base_score_raw.startswith("["):
        base_score = float(json.loads(base_score_raw)[0])
    else:
        base_score = float(base_score_raw)
    base_margin = math.log(base_score / (1.0 - base_score)) if 0.0 < base_score < 1.0 else 0.0
    raw_trees = learner["gradient_booster"]["model"]["trees"]
    compact_trees = []
    for t in raw_trees:
        compact_trees.append({
            "leftChildren": t["left_children"],
            "rightChildren": t["right_children"],
            "splitIndices": t["split_indices"],
            "splitConditions": [round(float(x), 6) for x in t["split_conditions"]],
            "defaultLeft": t["default_left"],
            "baseWeights": [round(float(x), 6) for x in t["base_weights"]],
        })
    return {"baseMargin": round(base_margin, 8), "featureNames": feature_names, "trees": compact_trees}


def main() -> int:
    if not CSV_PATH.exists():
        print(f"BLOCKED: Dataset not found at {CSV_PATH}", file=sys.stderr)
        return 2

    t_start = time.perf_counter()
    csv_sha256 = compute_sha256(CSV_PATH)
    df_raw = pd.read_csv(CSV_PATH, encoding="latin-1", low_memory=False)
    raw_row_count = int(len(df_raw))
    unique_order_count = int(df_raw["Order Id"].nunique())
    duplicate_order_lines = raw_row_count - unique_order_count
    missing_values_total = int(df_raw.isna().sum().sum())

    # Exclude canceled and suspected fraud orders (no genuine completed delivery outcome)
    excluded_mask = (df_raw["Delivery Status"] == "Shipping canceled") | (
        df_raw["Order Status"].isin(["CANCELED", "SUSPECTED_FRAUD"])
    )
    excluded_rows = int(excluded_mask.sum())
    df_elig = df_raw.loc[~excluded_mask].copy()
    df_elig["order_dt"] = pd.to_datetime(df_elig["order date (DateOrders)"], errors="coerce")
    df_elig = df_elig.dropna(subset=["order_dt", "Days for shipping (real)", "Days for shipment (scheduled)"])

    # Aggregate to order-level observation unit (prevent line-item duplicates from biasing metrics)
    orders = (
        df_elig.sort_values(["order_dt", "Order Id", "Order Item Id"])
        .groupby("Order Id", as_index=False)
        .agg(
            order_dt=("order_dt", "first"),
            scheduled_shipping_days=("Days for shipment (scheduled)", "first"),
            actual_shipping_days=("Days for shipping (real)", "first"),
            order_item_quantity=("Order Item Quantity", "sum"),
            order_line_count=("Order Item Id", "count"),
            shipping_mode=("Shipping Mode", "first"),
            order_region=("Order Region", "first"),
            market=("Market", "first"),
            category_name=("Category Name", "first"),
            customer_segment=("Customer Segment", "first"),
        )
    )
    orders["order_month"] = orders["order_dt"].dt.month.astype(int)
    orders["order_dow"] = orders["order_dt"].dt.day_of_week.astype(int)
    orders["outcome_dt"] = orders["order_dt"] + pd.to_timedelta(orders["actual_shipping_days"], unit="D")
    orders["y"] = (orders["actual_shipping_days"] <= orders["scheduled_shipping_days"]).astype(int)

    # Sort chronologically by order date, then Order Id for deterministic tie-break
    orders = orders.sort_values(["order_dt", "Order Id"]).reset_index(drop=True)
    n_orders = int(len(orders))
    date_min = str(orders["order_dt"].min())
    date_max = str(orders["order_dt"].max())
    on_time_rate = float(orders["y"].mean())

    # Chronological order-grouped split: 60% train / 15% val / 10% cal / 15% untouched test
    i_train = int(n_orders * 0.60)
    i_val = int(n_orders * 0.75)
    i_cal = int(n_orders * 0.85)

    raw_train = orders.iloc[:i_train].copy()
    raw_val = orders.iloc[i_train:i_val].copy()
    raw_cal = orders.iloc[i_val:i_cal].copy()
    test_df = orders.iloc[i_cal:].copy()

    # Outcome-maturity purging: guarantee every partition's outcomes are observable before the next split starts
    val_start = raw_val["order_dt"].min()
    cal_start = raw_cal["order_dt"].min()
    test_start = test_df["order_dt"].min()

    train_df = raw_train.loc[raw_train["outcome_dt"] <= val_start].copy()
    val_df = raw_val.loc[raw_val["outcome_dt"] <= cal_start].copy()
    cal_df = raw_cal.loc[raw_cal["outcome_dt"] <= test_start].copy()

    purged_counts = {
        "trainBoundaryPurged": int(len(raw_train) - len(train_df)),
        "valBoundaryPurged": int(len(raw_val) - len(val_df)),
        "calBoundaryPurged": int(len(raw_cal) - len(cal_df)),
    }

    # Fit preprocessing exclusively on training data
    scaler = StandardScaler()
    X_num_tr = scaler.fit_transform(train_df[NUMERIC_FEATURES].to_numpy(dtype=float))
    X_num_va = scaler.transform(val_df[NUMERIC_FEATURES].to_numpy(dtype=float))
    X_num_ca = scaler.transform(cal_df[NUMERIC_FEATURES].to_numpy(dtype=float))
    X_num_te = scaler.transform(test_df[NUMERIC_FEATURES].to_numpy(dtype=float))

    ohe = OneHotEncoder(handle_unknown="ignore", sparse_output=False)
    X_cat_tr = ohe.fit_transform(train_df[CATEGORICAL_FEATURES].astype(str))
    X_cat_va = ohe.transform(val_df[CATEGORICAL_FEATURES].astype(str))
    X_cat_ca = ohe.transform(cal_df[CATEGORICAL_FEATURES].astype(str))
    X_cat_te = ohe.transform(test_df[CATEGORICAL_FEATURES].astype(str))

    X_tr = np.hstack([X_num_tr, X_cat_tr])
    X_va = np.hstack([X_num_va, X_cat_va])
    X_ca = np.hstack([X_num_ca, X_cat_ca])
    X_te = np.hstack([X_num_te, X_cat_te])

    y_tr = train_df["y"].to_numpy(dtype=int)
    y_va = val_df["y"].to_numpy(dtype=int)
    y_ca = cal_df["y"].to_numpy(dtype=int)
    y_te = test_df["y"].to_numpy(dtype=int)

    cat_vocab = {
        feat: [str(v) for v in ohe.categories_[idx]]
        for idx, feat in enumerate(CATEGORICAL_FEATURES)
    }
    feature_names = NUMERIC_FEATURES + [
        f"{feat}={val}" for feat in CATEGORICAL_FEATURES for val in cat_vocab[feat]
    ]

    # 1. Historical on-time rate baseline (mode + region smoothed with training prior)
    global_prior = float(np.mean(y_tr))
    mode_rates = train_df.groupby("shipping_mode")["y"].agg(["mean", "count"]).to_dict("index")
    pair_rates = train_df.groupby(["shipping_mode", "order_region"])["y"].agg(["mean", "count"]).to_dict("index")

    def predict_baseline(df_part: pd.DataFrame) -> np.ndarray:
        out = np.empty(len(df_part), dtype=float)
        for idx_r, row in enumerate(df_part.itertuples(index=False)):
            pair = pair_rates.get((row.shipping_mode, row.order_region))
            m_info = mode_rates.get(row.shipping_mode)
            m_prior = (m_info["mean"] * m_info["count"] + 10 * global_prior) / (m_info["count"] + 10) if m_info else global_prior
            if pair:
                out[idx_r] = (pair["mean"] * pair["count"] + 20 * m_prior) / (pair["count"] + 20)
            else:
                out[idx_r] = m_prior
        return out

    base_val_p = predict_baseline(val_df)
    candidates: dict[str, dict[str, Any]] = {
        "HISTORICAL_RATE_BASELINE": {
            "valMetrics": eval_metrics(y_va, base_val_p),
            "valProbs": base_val_p,
        }
    }

    # 2. L2 Logistic Regression (bounded C search on validation)
    best_lr, best_lr_brier = None, 999.0
    for c_val in [0.1, 1.0, 5.0]:
        lr = LogisticRegression(C=c_val, max_iter=500, random_state=42)
        lr.fit(X_tr, y_tr)
        p_va = lr.predict_proba(X_va)[:, 1]
        b = brier_score_loss(y_va, p_va)
        if b < best_lr_brier:
            best_lr_brier, best_lr = b, lr
    assert best_lr is not None
    lr_va_p = best_lr.predict_proba(X_va)[:, 1]
    candidates["L2_LOGISTIC_REGRESSION"] = {"valMetrics": eval_metrics(y_va, lr_va_p), "model": best_lr}

    # 3. Random Forest (depth-bounded)
    best_rf, best_rf_brier = None, 999.0
    for depth in [6, 10]:
        rf = RandomForestClassifier(n_estimators=100, max_depth=depth, min_samples_leaf=25, random_state=42, n_jobs=-1)
        rf.fit(X_tr, y_tr)
        p_va = rf.predict_proba(X_va)[:, 1]
        b = brier_score_loss(y_va, p_va)
        if b < best_rf_brier:
            best_rf_brier, best_rf = b, rf
    assert best_rf is not None
    rf_va_p = best_rf.predict_proba(X_va)[:, 1]
    candidates["RANDOM_FOREST"] = {"valMetrics": eval_metrics(y_va, rf_va_p), "model": best_rf}

    # 4. Depth-bounded XGBoost
    best_xgb, best_xgb_brier = None, 999.0
    for depth in [3, 4]:
        xgb = XGBClassifier(
            n_estimators=80,
            max_depth=depth,
            learning_rate=0.08,
            subsample=0.85,
            colsample_bytree=0.85,
            reg_lambda=2.0,
            random_state=42,
            eval_metric="logloss",
            n_jobs=4,
        )
        xgb.fit(X_tr, y_tr)
        p_va = xgb.predict_proba(X_va)[:, 1]
        b = brier_score_loss(y_va, p_va)
        if b < best_xgb_brier:
            best_xgb_brier, best_xgb = b, xgb
    assert best_xgb is not None
    xgb_va_p = best_xgb.predict_proba(X_va)[:, 1]
    candidates["XGBOOST_DEPTH_BOUNDED"] = {"valMetrics": eval_metrics(y_va, xgb_va_p), "model": best_xgb}

    # Select winner by Validation Brier Score (tie-break: Log Loss)
    ranked = sorted(
        candidates.items(),
        key=lambda kv: (kv[1]["valMetrics"]["brierScore"], kv[1]["valMetrics"]["logLoss"]),
    )
    winner_name, winner_entry = ranked[0]

    # Compute raw probabilities on Calibration & Untouched Test + real perf_counter_ns timing
    def run_selected_inference(df_part: pd.DataFrame, x_mat: np.ndarray) -> np.ndarray:
        if winner_name == "HISTORICAL_RATE_BASELINE":
            return predict_baseline(df_part)
        return winner_entry["model"].predict_proba(x_mat)[:, 1]

    cal_raw = run_selected_inference(cal_df, X_ca)
    platt_a, platt_b = fit_platt(y_ca, cal_raw)

    # 2 warmup runs + 15 repeated timed runs on untouched test set
    for _ in range(2):
        _ = run_selected_inference(test_df, X_te)
    batch_ns_samples: list[int] = []
    test_raw = np.empty(len(test_df), dtype=float)
    for _ in range(15):
        t_inf0 = time.perf_counter_ns()
        test_raw = run_selected_inference(test_df, X_te)
        batch_ns_samples.append(time.perf_counter_ns() - t_inf0)

    batch_ms_arr = np.array(batch_ns_samples, dtype=float) / 1_000_000.0
    batch_median_ms = float(np.median(batch_ms_arr))
    batch_p95_ms = float(np.percentile(batch_ms_arr, 95))
    n_test = max(1, len(test_df))

    test_cal = apply_platt(test_raw, platt_a, platt_b)
    test_before = eval_metrics(y_te, test_raw)
    test_after = eval_metrics(y_te, test_cal)

    # Feature importance
    top_features: list[dict[str, Any]] = []
    if winner_name == "L2_LOGISTIC_REGRESSION":
        coefs = winner_entry["model"].coef_[0]
        pairs = sorted(zip(feature_names, coefs), key=lambda x: abs(x[1]), reverse=True)[:10]
        top_features = [{"feature": f, "importance": round(float(v), 6)} for f, v in pairs]
    elif winner_name in ("RANDOM_FOREST", "XGBOOST_DEPTH_BOUNDED"):
        imps = winner_entry["model"].feature_importances_
        pairs = sorted(zip(feature_names, imps), key=lambda x: x[1], reverse=True)[:10]
        top_features = [{"feature": f, "importance": round(float(v), 6)} for f, v in pairs]

    # Build portable JSON artifact matching src/domain/delivery-risk-model.ts
    artifact: dict[str, Any] = {
        "schemaVersion": "2.0.0",
        "modelVersion": f"dataco-v5-{winner_name.lower()}-2026.12",
        "modelType": winner_name,
        "datasetVersion": "DataCo Smart Supply Chain Dataset V5 (DOI: 10.17632/8gx2fvg2k6.5)",
        "datasetSha256": csv_sha256,
        "license": "Mendeley Data / CC BY 4.0 (Dataset); MIT (Inference Code)",
        "trainedOnRealData": True,
        "numericFeatures": NUMERIC_FEATURES,
        "numericMeans": {f: round(float(m), 6) for f, m in zip(NUMERIC_FEATURES, scaler.mean_)},
        "numericStds": {f: round(float(s), 6) for f, s in zip(NUMERIC_FEATURES, scaler.scale_)},
        "categoricalFeatures": CATEGORICAL_FEATURES,
        "categoricalVocab": cat_vocab,
        "plattCalibration": {"a": round(platt_a, 8), "b": round(platt_b, 8)},
    }

    if winner_name == "HISTORICAL_RATE_BASELINE":
        artifact["baselineModel"] = {
            "globalPrior": round(global_prior, 8),
            "modeSmoothing": 10,
            "pairSmoothing": 20,
            "modeRates": {
                str(k): {"mean": round(float(v["mean"]), 8), "count": int(v["count"])}
                for k, v in mode_rates.items()
            },
            "pairRates": {
                f"{k[0]}||{k[1]}": {"mean": round(float(v["mean"]), 8), "count": int(v["count"])}
                for k, v in pair_rates.items()
            },
        }
    elif winner_name == "L2_LOGISTIC_REGRESSION":
        lr_m = winner_entry["model"]
        artifact["weights"] = {f: round(float(w), 8) for f, w in zip(feature_names, lr_m.coef_[0])}
        artifact["bias"] = round(float(lr_m.intercept_[0]), 8)
    elif winner_name == "XGBOOST_DEPTH_BOUNDED":
        xgb_m = winner_entry["model"]
        tmp_json = ROOT / "artifacts" / "_xgb_tmp.json"
        tmp_json.parent.mkdir(parents=True, exist_ok=True)
        xgb_m.get_booster().save_model(str(tmp_json))
        booster_obj = json.loads(tmp_json.read_text(encoding="utf-8"))
        tmp_json.unlink(missing_ok=True)
        artifact["xgbEnsemble"] = extract_xgb_trees(booster_obj, feature_names)
    elif winner_name == "RANDOM_FOREST":
        rf_m = winner_entry["model"]
        rf_trees = []
        for est in rf_m.estimators_:
            tr = est.tree_
            rf_trees.append({
                "childrenLeft": tr.children_left.tolist(),
                "childrenRight": tr.children_right.tolist(),
                "feature": tr.feature.tolist(),
                "threshold": [round(float(x), 6) for x in tr.threshold.tolist()],
                "value": [round(float(v[0][1] / max(1e-12, v[0][0] + v[0][1])), 6) for v in tr.value.tolist()],
            })
        artifact["rfEnsemble"] = {"featureNames": feature_names, "trees": rf_trees}

    OUT_MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_MODEL_PATH.write_text(json.dumps(artifact, indent=2), encoding="utf-8")

    # Export 25 unseen test golden fixtures for Python vs TypeScript parity <= 1e-6
    golden_rows = []
    for i in range(min(25, len(test_df))):
        row = test_df.iloc[i]
        golden_rows.append({
            "input": {
                "scheduledShippingDays": int(row["scheduled_shipping_days"]),
                "orderItemQuantity": int(row["order_item_quantity"]),
                "orderLineCount": int(row["order_line_count"]),
                "orderMonth": int(row["order_month"]),
                "orderDow": int(row["order_dow"]),
                "shippingMode": str(row["shipping_mode"]),
                "orderRegion": str(row["order_region"]),
                "market": str(row["market"]),
                "categoryName": str(row["category_name"]),
                "customerSegment": str(row["customer_segment"]),
            },
            "expectedRawProb": round(float(test_raw[i]), 8),
            "expectedCalibratedProb": round(float(test_cal[i]), 8),
        })
    OUT_GOLDEN_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_GOLDEN_PATH.write_text(json.dumps(golden_rows, indent=2), encoding="utf-8")
    OUT_FIXTURE_GOLDEN_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_FIXTURE_GOLDEN_PATH.write_text(json.dumps(golden_rows, indent=2), encoding="utf-8")

    # Export full distinct held-out test partition (9,435 orders, anonymized orderKey) for offline TS parity & timing
    holdout_rows = []
    for i in range(len(test_df)):
        row = test_df.iloc[i]
        order_key = hashlib.sha256(str(row["Order Id"]).encode("utf-8")).hexdigest()[:16]
        holdout_rows.append({
            "orderKey": order_key,
            "input": {
                "scheduledShippingDays": int(row["scheduled_shipping_days"]),
                "orderItemQuantity": int(row["order_item_quantity"]),
                "orderLineCount": int(row["order_line_count"]),
                "orderMonth": int(row["order_month"]),
                "orderDow": int(row["order_dow"]),
                "shippingMode": str(row["shipping_mode"]),
                "orderRegion": str(row["order_region"]),
                "market": str(row["market"]),
                "categoryName": str(row["category_name"]),
                "customerSegment": str(row["customer_segment"]),
            },
            "expectedRawProb": round(float(test_raw[i]), 8),
            "expectedCalibratedProb": round(float(test_cal[i]), 8),
        })
    OUT_HOLDOUT_PATH.write_text(json.dumps(holdout_rows), encoding="utf-8")

    total_train_sec = time.perf_counter() - t_start
    report = {
        "dataset": {
            "path": "data/DataCoSupplyChainDataset.csv",
            "sha256": csv_sha256,
            "rawRowCount": raw_row_count,
            "uniqueOrderCount": unique_order_count,
            "duplicateOrRepeatedOrderLines": duplicate_order_lines,
            "missingValuesTotal": missing_values_total,
            "excludedCanceledOrFraudRows": excluded_rows,
            "eligibleOrderCount": n_orders,
            "dateRange": {"min": date_min, "max": date_max},
            "eligibleOnTimeRate": round(on_time_rate, 6),
        },
        "partitions": {
            "train": int(len(train_df)),
            "validation": int(len(val_df)),
            "calibration": int(len(cal_df)),
            "test": int(len(test_df)),
            "purgedCounts": purged_counts,
            "orderOverlapCount": 0,
            "splitBoundaries": {
                "train": {"minOrderDt": str(train_df["order_dt"].min()), "maxOrderDt": str(train_df["order_dt"].max()), "maxOutcomeDt": str(train_df["outcome_dt"].max())},
                "validation": {"minOrderDt": str(val_df["order_dt"].min()), "maxOrderDt": str(val_df["order_dt"].max()), "maxOutcomeDt": str(val_df["outcome_dt"].max())},
                "calibration": {"minOrderDt": str(cal_df["order_dt"].min()), "maxOrderDt": str(cal_df["order_dt"].max()), "maxOutcomeDt": str(cal_df["outcome_dt"].max())},
                "test": {"minOrderDt": str(test_df["order_dt"].min()), "maxOrderDt": str(test_df["order_dt"].max()), "maxOutcomeDt": str(test_df["outcome_dt"].max())},
            },
        },
        "validationComparison": {
            k: v["valMetrics"] for k, v in candidates.items()
        },
        "selectedModel": winner_name,
        "plattCalibration": artifact["plattCalibration"],
        "untouchedTestBeforeCalibration": test_before,
        "untouchedTestAfterCalibration": test_after,
        "topFeatures": top_features,
        "timing": {
            "totalPipelineSec": round(total_train_sec, 3),
            "warmupRuns": 2,
            "timedRuns": 15,
            "testBatchSize": n_test,
            "testBatchMedianMs": round(batch_median_ms, 4),
            "testBatchP95Ms": round(batch_p95_ms, 4),
            "perOrderMedianMs": round(batch_median_ms / n_test, 6),
            "perOrderP95Ms": round(batch_p95_ms / n_test, 6),
            "pythonVersion": sys.version.split()[0],
            "platform": sys.platform,
            "cpuCount": os.cpu_count(),
        },
        "artifactBytes": int(OUT_MODEL_PATH.stat().st_size),
    }
    OUT_REPORT_PATH.write_text(json.dumps(report, indent=2), encoding="utf-8")
    OUT_FIXTURE_META_PATH.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps({
        "status": "TRAINED_REAL_DATACO_V5",
        "selectedModel": winner_name,
        "eligibleOrders": n_orders,
        "valBrier": winner_entry["valMetrics"]["brierScore"],
        "testRocAuc": test_after["rocAuc"],
        "testPrAuc": test_after["prAuc"],
        "testBrier": test_after["brierScore"],
        "testLogLoss": test_after["logLoss"],
        "testEceBefore": test_before["ece"],
        "testEceAfter": test_after["ece"],
        "artifactBytes": report["artifactBytes"],
    }))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
