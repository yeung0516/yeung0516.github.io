#!/usr/bin/env python3
"""Invariants for the weekly panel and the production weight file."""
from __future__ import annotations

import csv
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
panel_path = ROOT / "data" / "weekly_panel.csv"
weights = json.loads((ROOT / "weights.json").read_text())["weights"]

with panel_path.open(newline="") as handle:
    rows = list(csv.DictReader(handle))


def filled(column):
    return sum(1 for row in rows if row.get(column, "").strip() != "") / len(rows)


assert len(rows) > 400, "expected a multi-year weekly panel"
assert filled("s_vix") > 0.9
assert filled("s_breadthAlt") > 0.9
assert filled("s_capitalFlow") > 0.4
assert filled("s_shortInterest") < 0.25
assert abs(sum(weights.values()) - 1.0) < 1e-6
assert "capitalFlow" not in weights
assert "shortInterest" not in weights
assert weights["vix"] > weights["creditSpread"]
print("ok", {"rows": len(rows), "vix_w": weights["vix"], "n_weights": len(weights)})
