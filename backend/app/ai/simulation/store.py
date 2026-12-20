"""Small file store for gate widths and the prediction-versus-reality log (what-if)."""
from __future__ import annotations

import json
import threading
import time
from pathlib import Path

DATA_DIR = Path(__file__).resolve().parents[3] / "data"
WIDTHS_FILE = DATA_DIR / "gate_widths.json"
LOG_FILE = DATA_DIR / "forecast_log.jsonl"
MAX_LOG_LINES = 600
MIN_W, MAX_W = 0.5, 40.0
_lock = threading.Lock()


def load_widths() -> dict[str, float]:
    try:
        raw = json.loads(WIDTHS_FILE.read_text())
        return {str(k): float(v) for k, v in raw.items() if MIN_W <= float(v) <= MAX_W}
    except Exception:  # noqa: BLE001
        return {}


def save_widths(widths: dict[str, float]) -> dict[str, float]:
    clean = {}
    for k, v in widths.items():
        if v is None or v == "":
            continue
        w = float(v)
        if not (MIN_W <= w <= MAX_W):
            raise ValueError(f"Width for {k} must be between {MIN_W} and {MAX_W} metres")
        clean[str(k)] = round(w, 2)
    with _lock:
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        WIDTHS_FILE.write_text(json.dumps(clean))
    return clean


def _append(rec: dict) -> None:
    with _lock:
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        lines = LOG_FILE.read_text().splitlines() if LOG_FILE.exists() else []
        lines.append(json.dumps(rec))
        LOG_FILE.write_text("\n".join(lines[-MAX_LOG_LINES:]) + "\n")


def record_snapshot(live: dict[str, float], now: float | None = None) -> None:
    """What the cameras show right now (risk per zone code)."""
    _append({"t": now or time.time(), "kind": "snap", "now": {k: round(v, 2) for k, v in live.items()}})


def record_prediction(horizon: int, predicted: dict[str, float], now: float | None = None) -> None:
    """The no-change forecast for ``horizon`` minutes ahead (this can be checked later)."""
    _append({"t": now or time.time(), "kind": "pred", "h": int(horizon),
             "pred": {k: round(v, 2) for k, v in predicted.items()}})


def accuracy(now: float | None = None) -> dict:
    """Compare earlier no-change forecasts with what the cameras showed at that time."""
    now = now or time.time()
    try:
        recs = [json.loads(x) for x in LOG_FILE.read_text().splitlines() if x.strip()]
    except Exception:  # noqa: BLE001
        recs = []
    snaps = [r for r in recs if r.get("kind") == "snap"]
    preds = [r for r in recs if r.get("kind") == "pred"]
    pairs = []
    for p in preds:
        due = p["t"] + p["h"] * 60
        if due > now:
            continue
        tol = max(45.0, 0.3 * p["h"] * 60)
        near = [s for s in snaps if abs(s["t"] - due) <= tol and s["t"] > p["t"]]
        if not near:
            continue
        s = min(near, key=lambda s: abs(s["t"] - due))
        for code, pv in p["pred"].items():
            if code in s["now"]:
                pairs.append({"zone": code, "predicted": pv, "actual": s["now"][code], "minutes": p["h"], "at": s["t"]})
    errs = [abs(x["predicted"] - x["actual"]) for x in pairs]
    n = len(errs)
    return {
        "matched": n,
        "predictions_waiting": sum(1 for p in preds if p["t"] + p["h"] * 60 > now),
        "mean_error": round(sum(errs) / n, 1) if n else None,
        "within_10": round(100.0 * sum(1 for e in errs if e <= 10) / n) if n else None,
        "recent": sorted(pairs, key=lambda x: x["at"], reverse=True)[:6],
    }
