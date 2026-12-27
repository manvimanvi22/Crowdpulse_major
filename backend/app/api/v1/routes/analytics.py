"""Analytics: risk trend for one analysed clip, and a hotspot ranking built from every analysed clip.

Everything here comes from real analysis runs. With no analysed clip the endpoints return
empty results, never made-up numbers.
"""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.analytics.frame_risk import HOT, live_series, run_series, summarize
from app.ai.analytics.session import LIVE_ID, as_utc, clear_all, is_visible, live_feed
from app.ai.risk.dcrs import DCRSEngine
from app.infrastructure.persistence.database import get_db
from app.infrastructure.persistence.models import DetectionRunModel, VideoAssetModel
from app.infrastructure.persistence.twin_store import twin_store

router = APIRouter()
_risk = DCRSEngine()

HOTSPOT_RUNS = 20  # newest analysed clips used for the ranking


def _venue_zones() -> list[dict]:
    return list(twin_store.venue.get("zones") or [])


async def _runs(db: AsyncSession, limit: int) -> list[DetectionRunModel]:
    res = await db.execute(
        select(DetectionRunModel)
        .where(DetectionRunModel.status == "completed")
        .order_by(DetectionRunModel.created_at.desc())
        .limit(limit * 3)
    )
    # Only clips analysed since the backend started (or since the last clear).
    return [r for r in res.scalars().all() if r.timeline and is_visible(r.created_at)][:limit]


async def _names(db: AsyncSession, runs: list[DetectionRunModel]) -> dict:
    ids = {r.video_id for r in runs}
    if not ids:
        return {}
    res = await db.execute(select(VideoAssetModel).where(VideoAssetModel.id.in_(ids)))
    return {v.id: v.original_filename for v in res.scalars().all()}


def _live_name() -> str:
    return live_feed.label or "Live camera"


@router.get("/trends")
async def crowd_trends(
    zone: str | None = Query(default=None, description="Zone code. Default: the zone with the highest risk."),
    run_id: str | None = Query(default=None, description="Analysed clip, or 'live'. Default: the newest."),
    db: AsyncSession = Depends(get_db),
):
    """Risk and people count over time for one analysed clip (or the live camera) and one zone."""
    runs = await _runs(db, 12)
    names = await _names(db, runs)
    live_on = live_feed.has_data()
    listing = [
        {
            "id": str(r.id),
            "name": names.get(r.video_id, "Clip"),
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r in runs
    ]
    if live_on:
        listing.insert(0, {"id": LIVE_ID, "name": _live_name(), "created_at": None, "live": True})
    if not listing:
        return {"source": "none", "points": [], "runs": [], "zones": [], "zone_code": None}

    # Default view: whatever was analysed most recently, the live camera or the newest clip.
    newest_run_ts = as_utc(runs[0].created_at).timestamp() if runs and runs[0].created_at else 0.0
    use_live = live_on and (
        run_id == LIVE_ID or (not run_id and (not runs or live_feed.updated >= newest_run_ts))
    )
    venue_zones = _venue_zones()
    zone_names = {z["code"]: z["name"] for z in venue_zones}
    adjacency = twin_store.adjacency()
    if use_live:
        series = live_series(live_feed.snapshot(), venue_zones, adjacency)
        chosen_id, clip_name = LIVE_ID, _live_name()
    else:
        run = next((r for r in runs if str(r.id) == run_id), runs[0] if runs else None)
        if run is None:
            return {"source": "none", "points": [], "runs": listing, "zones": [], "zone_code": None}
        series = run_series(run, venue_zones, adjacency)
        chosen_id, clip_name = str(run.id), names.get(run.video_id, "Clip")

    stats = {c: summarize(s["points"], s["step"]) for c, s in series.items()}
    zones = [
        {"code": c, "name": zone_names.get(c, c), "peak_dcrs": stats[c]["peak_dcrs"]}
        for c in sorted(series)
    ]
    want = (zone or "").upper()
    if want not in series:
        ranked = sorted(series, key=lambda c: (-(stats[c]["peak_dcrs"] or -1), c))
        want = ranked[0] if ranked else None
    if not want:
        return {"source": "none", "points": [], "runs": listing, "zones": zones, "zone_code": None}

    s = series[want]
    return {
        "source": "live" if use_live else "detection_run",
        "run_id": chosen_id,
        "clip_name": clip_name,
        "zone_code": want,
        "zone_name": zone_names.get(want, want),
        "zones": zones,
        "runs": listing,
        "reported": s["reported"],
        "summary": stats[want],
        "points": s["points"],
        "step_seconds": round(s["step"], 2),
    }


@router.post("/clear")
async def clear_analytics():
    """Start the Analytics page from empty. Saved clips and reports are not deleted."""
    clear_all()
    return {"ok": True}


@router.get("/hotspots")
async def historical_hotspots(db: AsyncSession = Depends(get_db)):
    """Rank zones by the share of analysed time they spent at Orange risk or higher."""
    runs = await _runs(db, HOTSPOT_RUNS)
    live_on = live_feed.has_data()
    if not runs and not live_on:
        return {"hotspots": [], "count": 0, "runs_used": 0}

    venue_zones = _venue_zones()
    zone_names = {z["code"]: z["name"] for z in venue_zones}
    adjacency = twin_store.adjacency()
    agg: dict[str, dict] = {}
    sources = [run_series(run, venue_zones, adjacency) for run in runs]
    if live_on:
        sources.append(live_series(live_feed.snapshot(), venue_zones, adjacency))
    for per_zone in sources:
        for code, s in per_zone.items():
            live = [p for p in s["points"] if not p["dark"] and p["dcrs"] is not None]
            if not live:
                continue
            a = agg.setdefault(code, {"frames": 0, "hot": 0, "sum": 0.0, "peak": 0.0, "runs": 0})
            a["frames"] += len(live)
            a["hot"] += sum(1 for p in live if p["dcrs"] >= HOT)
            a["sum"] += sum(p["dcrs"] for p in live)
            a["peak"] = max(a["peak"], max(p["dcrs"] for p in live))
            a["runs"] += 1

    rows = []
    for code, a in agg.items():
        share = a["hot"] / a["frames"]
        peak = round(a["peak"], 1)
        rows.append(
            {
                "zone_code": code,
                "zone_name": zone_names.get(code, code),
                "hot_share": round(share, 4),
                "avg_dcrs": round(a["sum"] / a["frames"], 1),
                "peak_dcrs": peak,
                "band": _risk.band(peak).value,
                "runs": a["runs"],
                "frames": a["frames"],
                "recommendation": (
                    "Add marshals here and keep an exit open before crowds build"
                    if share >= 0.25 or peak >= HOT
                    else "Standard staffing is enough"
                ),
            }
        )
    rows.sort(key=lambda r: (-r["hot_share"], -r["peak_dcrs"], -r["avg_dcrs"], r["zone_code"]))
    for i, r in enumerate(rows, start=1):
        r["rank"] = i
    return {"hotspots": rows, "count": len(rows), "runs_used": len(sources)}
