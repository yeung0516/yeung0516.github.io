#!/usr/bin/env python3
"""Walk-forward XGBoost and CatBoost regression on the weekly factor panel.

The fit is research only. Production scoring stays the weighted average in
src/scoring.js. This script does not write model files.
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent

FEATURE_COLS = [
    "s_vix",
    "s_credit",
    "s_curve",
    "s_momentum",
    "s_claims",
    "s_consumer",
    "s_financialStress",
    "s_correlation",
    "s_fedFunds",
    "s_dollar",
    "s_fundFlows",
    "s_breadthAlt",
    "s_capitalFlow",
    "s_shortInterest",
]


def require_libraries():
    try:
        import numpy as np
        import pandas as pd
        from catboost import CatBoostRegressor
        from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
        from xgboost import XGBRegressor
    except ImportError as error:
        print(f"optional training libraries are not installed: {error}", file=sys.stderr)
        raise SystemExit(2) from error
    return np, pd, XGBRegressor, CatBoostRegressor, mean_absolute_error, mean_squared_error, r2_score


def metrics(y_true, y_pred, np, mean_squared_error, mean_absolute_error, r2_score):
    y_true = np.asarray(y_true, dtype=float)
    y_pred = np.asarray(y_pred, dtype=float)
    mask = np.isfinite(y_true) & np.isfinite(y_pred)
    y_true, y_pred = y_true[mask], y_pred[mask]
    if len(y_true) < 5:
        return {"rmse": None, "mae": None, "r2": None, "n": int(len(y_true))}
    return {
        "rmse": float(math.sqrt(mean_squared_error(y_true, y_pred))),
        "mae": float(mean_absolute_error(y_true, y_pred)),
        "r2": float(r2_score(y_true, y_pred)),
        "n": int(len(y_true)),
    }


def main():
    quick = "--quick" in sys.argv
    np, pd, XGBRegressor, CatBoostRegressor, mean_absolute_error, mean_squared_error, r2_score = require_libraries()
    weights = json.loads((ROOT / "weights.json").read_text())["weights"]
    if abs(sum(weights.values()) - 1.0) > 1e-6:
        raise SystemExit("weights.json does not sum to 1")
    if "capitalFlow" in weights or "shortInterest" in weights:
        raise SystemExit("rejected series must stay out of production weights")

    panel = pd.read_csv(ROOT / "data" / "weekly_panel.csv", parse_dates=["date"])
    panel = panel.dropna(subset=["target_dd"]).sort_values("date").reset_index(drop=True)
    if len(panel) < 200:
        raise SystemExit("weekly panel is too short to fit")

    min_train = 104
    test_size = 26
    step = 130 if quick else 26
    xgb_trees = 20 if quick else 250
    cat_iters = 20 if quick else 300
    xgb_oof = []
    cat_oof = []
    y_oof = []
    start = min_train
    while start + test_size <= len(panel):
        train = panel.iloc[:start]
        test = panel.iloc[start:start + test_size]
        xgb = XGBRegressor(
            n_estimators=xgb_trees,
            max_depth=3,
            learning_rate=0.05,
            subsample=0.9,
            colsample_bytree=0.8,
            reg_lambda=1.0,
            objective="reg:squarederror",
            random_state=42,
            n_jobs=1,
        )
        cat = CatBoostRegressor(
            iterations=cat_iters,
            depth=4,
            learning_rate=0.05,
            loss_function="RMSE",
            random_seed=42,
            verbose=False,
            allow_writing_files=False,
            thread_count=1,
        )
        xgb.fit(train[FEATURE_COLS], train["target_dd"])
        cat.fit(train[FEATURE_COLS], train["target_dd"])
        xgb_oof.extend(map(float, xgb.predict(test[FEATURE_COLS])))
        cat_oof.extend(map(float, cat.predict(test[FEATURE_COLS])))
        y_oof.extend(map(float, test["target_dd"]))
        start += step

    hold = panel.iloc[-26:]
    train_final = panel.iloc[:-26]
    xgb_f = XGBRegressor(
        n_estimators=30 if quick else 300,
        max_depth=3,
        learning_rate=0.05,
        subsample=0.9,
        colsample_bytree=0.8,
        reg_lambda=1.0,
        objective="reg:squarederror",
        random_state=42,
        n_jobs=1,
    )
    cat_f = CatBoostRegressor(
        iterations=30 if quick else 400,
        depth=4,
        learning_rate=0.05,
        loss_function="RMSE",
        random_seed=42,
        verbose=False,
        allow_writing_files=False,
        thread_count=1,
    )
    xgb_f.fit(train_final[FEATURE_COLS], train_final["target_dd"])
    cat_f.fit(train_final[FEATURE_COLS], train_final["target_dd"])
    holdout = {
        "xgb": metrics(hold["target_dd"], xgb_f.predict(hold[FEATURE_COLS]), np, mean_squared_error, mean_absolute_error, r2_score),
        "cat": metrics(hold["target_dd"], cat_f.predict(hold[FEATURE_COLS]), np, mean_squared_error, mean_absolute_error, r2_score),
    }
    oos = {
        "xgb": metrics(y_oof, xgb_oof, np, mean_squared_error, mean_absolute_error, r2_score),
        "cat": metrics(y_oof, cat_oof, np, mean_squared_error, mean_absolute_error, r2_score),
    }
    if not oos["xgb"]["rmse"] or not oos["cat"]["rmse"]:
        raise SystemExit("regression did not produce a finite error")
    print(json.dumps({"quick": quick, "rows": int(len(panel)), "oos": oos, "holdout": holdout}, indent=2))


if __name__ == "__main__":
    main()
