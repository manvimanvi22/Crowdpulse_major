"""A small model that learns how zone counts move, from the clips you have analysed.

What it learns: when a zone's count has been rising (or falling) over the last stretch of a clip,
how much does it change over the next stretch? One number pair (slope, intercept) is fitted with
ridge regression. It is tested on clips it was NOT trained on (leave one clip out) and compared
with the simple guess "no change". If it does not beat that guess, it is switched off (slope and
intercept become 0) so it can never make the forecast worse than assuming no change.

Time scale assumption (stated on screen): one stretch of a clip is treated as one minute of the
venue. With only short clips this is the weakest part, so the result is shown as an estimate.
"""
from __future__ import annotations

import hashlib
import json
import time
from pathlib import Path
from typing import Any, Iterable

import numpy as np

MODEL_PATH = Path(__file__).resolve().parents[3] / "data" / "trend_model.json"
MIN_POINTS = 25      # a zone series shorter than this is ignored
RIDGE = 0.5          # shrinks the slope towards 0
MAX_GROWTH = 0.12    # largest change per minute the model may suggest (12%)
MIN_SAMPLES = 12
MIN_CLIPS = 2


def _smooth(x: np.ndarray, k: int = 5) -> np.ndarray:
    if len(x) < k:
        return x
    pad = np.pad(x, (k // 2, k - 1 - k // 2), mode="edge")
    return np.convolve(pad, np.ones(k) / k, mode="valid")


def zone_series(timeline: Iterable[dict]) -> dict[str, np.ndarray]:
    """Per-zone count series from one run's timeline (per-frame zone_counts)."""
    cols: dict[str, list[float]] = {}
    rows = [r for r in timeline if isinstance(r, dict) and isinstance(r.get("zone_counts"), dict)]
    for r in rows:
        for z, c in r["zone_counts"].items():
            cols.setdefault(str(z), []).append(float(c))
    return {z: _smooth(np.array(v)) for z, v in cols.items() if len(v) >= MIN_POINTS}


def clip_key(timeline: list[dict]) -> str:
    """The same clip analysed twice gives the same counts, so both runs share one key."""
    sig = ",".join(str(r.get("count")) for r in timeline[:60] if isinstance(r, dict))
    return hashlib.sha1(sig.encode()).hexdigest()[:12]


def _momentum(w1: np.ndarray, w2: np.ndarray) -> float:
    """Relative change from window w1 to window w2."""
    return float((w2.mean() - w1.mean()) / (w1.mean() + 1.0))


def samples_from_series(s: np.ndarray) -> list[tuple[float, float]]:
    n = len(s)
    w = max(4, n // 6)
    out = []
    for p in range(2 * w, n - w + 1, max(1, w // 2)):
        x = _momentum(s[p - 2 * w:p - w], s[p - w:p])
        y = _momentum(s[p - w:p], s[p:p + w])
        out.append((x, y))
    return out


def current_momentum(s: np.ndarray) -> float:
    """Momentum over the last two stretches of a series (the input when predicting)."""
    n = len(s)
    w = max(4, n // 6)
    return _momentum(s[n - 2 * w:n - w], s[n - w:n])


def _fit(xy: list[tuple[float, float]]) -> tuple[float, float]:
    x = np.array([p[0] for p in xy])
    y = np.array([p[1] for p in xy])
    xm, ym = x.mean(), y.mean()
    a = float(((x - xm) * (y - ym)).sum() / (((x - xm) ** 2).sum() + RIDGE))
    return a, float(ym - a * xm)


def train(timelines: list[list[dict]]) -> dict[str, Any]:
    """Fit on the given run timelines and test on clips left out. Returns the model dict."""
    clips: dict[str, list[tuple[float, float]]] = {}
    for tl in timelines:
        key = clip_key(tl)
        if key in clips:
            continue
        pairs: list[tuple[float, float]] = []
        for s in zone_series(tl).values():
            pairs += samples_from_series(s)
        if pairs:
            clips[key] = pairs
    all_xy = [p for v in clips.values() for p in v]
    model: dict[str, Any] = {
        "slope": 0.0, "intercept": 0.0, "clips": len(clips), "samples": len(all_xy),
        "error_model": None, "error_baseline": None, "active": False, "trained_at": time.time(),
        "reason": "",
    }
    if len(clips) < MIN_CLIPS or len(all_xy) < MIN_SAMPLES:
        model["reason"] = f"Needs at least {MIN_CLIPS} different clips and {MIN_SAMPLES} samples; has {len(clips)} clips."
        return model
    err_m: list[float] = []
    err_b: list[float] = []
    for held, pairs in clips.items():
        train_xy = [p for k, v in clips.items() if k != held for p in v]
        if len(train_xy) < MIN_SAMPLES // 2:
            continue
        a, b = _fit(train_xy)
        for x, y in pairs:
            err_m.append(abs((a * x + b) - y))
            err_b.append(abs(y))
    a, b = _fit(all_xy)
    if err_m:
        model["error_model"] = round(float(np.mean(err_m)), 4)
        model["error_baseline"] = round(float(np.mean(err_b)), 4)
    if err_m and model["error_model"] < model["error_baseline"]:
        model.update(slope=round(a, 4), intercept=round(b, 4), active=True,
                     reason="Beat the 'no change' guess on clips it was not trained on.")
    else:
        model["reason"] = "Did not beat the 'no change' guess on unseen clips, so it is switched off."
    return model


def growth(model: dict[str, Any], s: np.ndarray) -> float:
    """Expected relative change per minute for a zone with this recent count series."""
    if not model.get("active") or len(s) < MIN_POINTS:
        return 0.0
    g = model["slope"] * current_momentum(s) + model["intercept"]
    return float(max(-MAX_GROWTH, min(MAX_GROWTH, g)))


def save(model: dict[str, Any], path: Path = MODEL_PATH) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(model))


def load(path: Path = MODEL_PATH) -> dict[str, Any] | None:
    try:
        return json.loads(path.read_text())
    except Exception:  # noqa: BLE001
        return None
