"""Per-frame risk for a finished analysis run.

Uses the same steps as the live pipeline (same density rule, same pressure rules, same
forecaster and the same risk formula), so the chart's numbers agree with the risk score
shown on the other pages. Nothing here changes how people are counted.
"""

from __future__ import annotations

import math
from uuid import UUID

from app.ai.forecasting.zone_forecaster import ZoneGraphForecaster, ZoneNodeState
from app.ai.risk.dcrs import DCRSEngine
from app.core.config import settings
from app.domain.entities.crowd import ZoneMetrics

_engine = DCRSEngine()
HOT = 60.0  # Orange and above


def _fov_density(count: int, area: float) -> float:
    return float(count) / max(6.0, min(float(area) * 0.08, 20.0))


def _metrics(code: str, count: int, zs: dict, area: float, density_mode: bool, zid: str) -> ZoneMetrics:
    speed = float(zs.get("mean_speed") or 0.0)
    opp = float(zs.get("opposing_flow") or 0.0)
    cong = float(zs.get("congestion_index") or 0.0)
    abnormal = float(zs.get("abnormal_motion") or 0.0)
    if density_mode:
        density = count / max(float(area), 1.0)
        exit_p = min(2.0, max(0.0, (density - 3.0) / 3.0) + opp * 0.5 + cong * 0.4)
        if speed < 0.15:
            speed = 1.2
    else:
        density = _fov_density(count, area)
        exit_p = min(2.0, density / 3.0 + opp * 0.5 + cong * 0.4)
        if count >= 4 and abnormal < 0.2:
            abnormal = min(1.0, 0.15 + count * 0.04)
    return ZoneMetrics(
        zone_id=UUID(zid),
        timestamp=0.0,
        count=int(count),
        density=round(density, 4),
        mean_speed=speed,
        opposing_flow=opp,
        group_cohesion=float(zs.get("group_cohesion") or 0.0),
        abnormal_motion=abnormal,
        exit_pressure=round(exit_p, 3),
        weather_factor=0.0,
        time_prior=0.5,
        historical_hotspot=0.2 if code != "B" else 0.45,
        emergency_flag=0.0,
        forecast_surge=max(cong, min(1.5, density / 4.0)),
    )


def _zone_count(point: dict, code: str) -> int:
    zc = point.get("zone_counts") or {}
    if zc:
        return int(zc.get(code) or 0)
    return int(point.get("count") or 0)


def run_series(run, venue_zones: list[dict], adjacency: dict[str, list[str]]) -> dict[str, dict]:
    """Return {zone_code: series} for one detection run.

    series = {"points": [{t, count, density, dcrs, band, dark}], "reported": {...}|None,
              "step": seconds between sampled frames}
    """
    summary = run.summary or {}
    timeline = run.timeline or []
    zsum = summary.get("zone_summary") or {}
    density_mode = (run.backend or "") == "density-map"
    by_code = {z["code"]: z for z in venue_zones}
    codes = [c for c in zsum if c in by_code] or [c for c in by_code]
    forecaster = ZoneGraphForecaster(adjacency)
    horizons = settings.forecast_horizons_min

    out: dict[str, dict] = {c: {"points": []} for c in codes}
    times = [float(p.get("time_sec") if p.get("time_sec") is not None else p.get("frame_index") or 0) for p in timeline]
    for p, t in zip(timeline, times):
        dark = bool(p.get("low_light"))
        mets = {}
        for c in codes:
            z = by_code[c]
            area = float(zsum.get(c, {}).get("area_m2") or z.get("area_m2") or 100.0)
            mets[z["id"]] = (c, _metrics(c, _zone_count(p, c), zsum.get(c, {}), area, density_mode, z["id"]))
        states = {
            zid: ZoneNodeState(
                zone_id=zid,
                density=m.density,
                mean_speed=m.mean_speed,
                outflow=max(0.05, m.mean_speed * (1 - min(m.exit_pressure, 1))),
                inflow=0.15 + 0.1 * m.time_prior,
            )
            for zid, (_, m) in mets.items()
        }
        fut = forecaster.forecast(states, horizons)
        for zid, (c, m) in mets.items():
            f10 = fut.get(zid, {}).get(10, m.density)
            surge = max(0.0, f10 - m.density) if not math.isnan(f10) else 0.0
            if m.forecast_surge < surge:
                m.forecast_surge = surge
            if dark:
                out[c]["points"].append(
                    {"t": round(t, 2), "count": _zone_count(p, c), "density": None, "dcrs": None, "band": None, "dark": True}
                )
                continue
            risk, _, _ = _engine.evaluate(m, horizon_minutes=10)
            out[c]["points"].append(
                {
                    "t": round(t, 2),
                    "count": m.count,
                    "density": round(m.density, 3),
                    "dcrs": round(risk.dcrs, 1),
                    "band": risk.band.value,
                    "dark": False,
                }
            )
    diffs = [b - a for a, b in zip(times, times[1:]) if b > a]
    step = sorted(diffs)[len(diffs) // 2] if diffs else float(summary.get("duration_sec") or 1.0)
    rbz = summary.get("risk_by_zone") or {}
    for c in codes:
        r = rbz.get(c)
        out[c]["reported"] = {"dcrs": r.get("dcrs"), "band": r.get("band")} if r else None
        out[c]["step"] = step
    return out


def summarize(points: list[dict], step: float) -> dict:
    live = [p for p in points if not p["dark"] and p["dcrs"] is not None]
    dark = len(points) - len(live)
    if not live:
        return {"frames": len(points), "dark_frames": dark, "peak_dcrs": None, "peak_count": None,
                "peak_t": None, "hot_share": 0.0, "hot_seconds": 0.0, "avg_dcrs": None}
    peak = max(live, key=lambda p: p["dcrs"])
    hot = sum(1 for p in live if p["dcrs"] >= HOT)
    return {
        "frames": len(points),
        "dark_frames": dark,
        "peak_dcrs": peak["dcrs"],
        "peak_band": peak["band"],
        "peak_t": peak["t"],
        "peak_count": max(p["count"] for p in live),
        "hot_share": round(hot / len(live), 4),
        "hot_seconds": round(hot * step, 1),
        "avg_dcrs": round(sum(p["dcrs"] for p in live) / len(live), 1),
    }


def live_series(windows, venue_zones: list[dict], adjacency: dict[str, list[str]]) -> dict[str, dict]:
    """Join the live windows into one series per zone, on one time axis (seconds since the camera started)."""
    out: dict[str, dict] = {}
    for offset, run in windows:
        for code, s in run_series(run, venue_zones, adjacency).items():
            o = out.setdefault(code, {"points": [], "reported": None, "step": s["step"]})
            o["points"].extend({**p, "t": round(p["t"] + offset, 2)} for p in s["points"])
            o["reported"], o["step"] = s["reported"], s["step"]
    return out
