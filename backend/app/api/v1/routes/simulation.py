"""What-if simulation API (Day 15)."""

from __future__ import annotations

from uuid import UUID, uuid4

from fastapi import APIRouter, Body, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.forecasting import trend_model
from app.ai.forecasting.zone_forecaster import ZoneGraphForecaster
from app.ai.risk.dcrs import DCRSEngine
from app.ai.simulation import store
from app.ai.simulation.what_if import WhatIfSimulator
from app.domain.entities.crowd import SimulationScenario
from app.infrastructure.persistence.database import get_db
from app.infrastructure.persistence.models import DetectionRunModel, SimulationModel
from app.infrastructure.persistence.seed import VENUE_ID
from app.infrastructure.persistence.twin_store import twin_store

router = APIRouter()


async def _learned_trends(db: AsyncSession) -> tuple[dict[str, float], dict]:
    """Learn from the saved analysis runs (retrains when the number of runs changes) and
    return the expected change per minute for each zone, plus a summary of how well it learned."""
    from sqlalchemy import select

    try:
        rows = (
            await db.execute(
                select(DetectionRunModel).where(DetectionRunModel.status == "completed").order_by(DetectionRunModel.created_at)
            )
        ).scalars().all()
        timelines = [r.timeline for r in rows if isinstance(r.timeline, list) and r.timeline]
        model = trend_model.load()
        if model is None or model.get("runs") != len(timelines):
            model = trend_model.train(timelines)
            model["runs"] = len(timelines)
            trend_model.save(model)
        trends: dict[str, float] = {}
        if timelines and model.get("active"):
            for code, series in trend_model.zone_series(timelines[-1]).items():
                g = trend_model.growth(model, series)
                if abs(g) >= 0.005:
                    trends[code] = round(g, 4)
        info = {k: model.get(k) for k in ("active", "clips", "samples", "error_model", "error_baseline", "reason")}
        return trends, info
    except Exception:  # noqa: BLE001  (the forecast still works without the learned trend)
        return {}, {"active": False, "reason": "The learned trend could not be loaded."}


@router.post("/what-if")
async def run_what_if(
    scenario: SimulationScenario,
    db: AsyncSession = Depends(get_db),
):
    if not twin_store.metrics:
        raise HTTPException(status_code=503, detail="Twin metrics not loaded")

    trends, learning = await _learned_trends(db)
    sim = WhatIfSimulator(
        forecaster=ZoneGraphForecaster(twin_store.adjacency()),
        risk_engine=DCRSEngine(),
        gate_widths=store.load_widths(),
        trends=trends,
        learning=learning,
    )
    result = sim.run(
        scenario=scenario,
        base_metrics=twin_store.metrics,
        zone_meta=twin_store.zone_meta_by_id(),
    )

    meta = twin_store.zone_meta_by_id()
    try:  # keep the forecast so it can be checked against reality later
        store.record_snapshot(sim.live_scores(twin_store.metrics, meta))
        store.record_prediction(
            scenario.horizon_minutes, sim.baseline_forecast(twin_store.metrics, meta, scenario.horizon_minutes)
        )
        acc = store.accuracy()
        if result.confidence == "medium" and acc["matched"] >= 10 and (acc["mean_error"] or 99) <= 10:
            result.confidence = "high"
            result.confidence_reason = (
                f"Earlier forecasts matched the cameras: {acc['matched']} checks, average error {acc['mean_error']} points."
            )
    except Exception:  # noqa: BLE001
        pass

    sim_id = uuid4()
    result.simulation_id = str(sim_id)
    payload = result.model_dump(mode="json")

    try:
        venue_raw = twin_store.venue.get("id") or str(VENUE_ID)
        venue_id = UUID(str(venue_raw))
        db.add(
            SimulationModel(
                id=sim_id,
                venue_id=venue_id,
                scenario=payload.get("scenario") or scenario.model_dump(mode="json"),
                result={
                    "predicted_peak_dcrs": result.predicted_peak_dcrs,
                    "baseline_peak_dcrs": result.baseline_peak_dcrs,
                    "dcrs_delta": result.dcrs_delta,
                    "congested_zones": result.congested_zones,
                    "narrative": result.narrative,
                    "zone_risks": result.zone_risks,
                    "explanations": result.explanations,
                    "assumptions": result.assumptions,
                    "timeline": result.timeline,
                    "learning": result.learning,
                    "options": result.options,
                    "recommended_actions": [
                        a.model_dump(mode="json") for a in result.recommended_actions
                    ],
                },
                status="completed",
            )
        )
        await db.commit()
        payload["persisted"] = True
    except Exception:  # noqa: BLE001
        await db.rollback()
        payload["persisted"] = False

    return payload


@router.get("/recent")
async def recent_simulations(limit: int = 10, db: AsyncSession = Depends(get_db)):
    from sqlalchemy import select

    result = await db.execute(
        select(SimulationModel).order_by(SimulationModel.created_at.desc()).limit(min(limit, 50))
    )
    rows = result.scalars().all()
    return [
        {
            "id": str(r.id),
            "venue_id": str(r.venue_id),
            "scenario": r.scenario,
            "result": r.result,
            "status": r.status,
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r in rows
    ]


def _exit_names() -> list[str]:
    names: set[str] = set()
    for meta in twin_store.zone_meta_by_id().values():
        names.update(meta.get("exits") or [])
    return sorted(names)


@router.get("/gate-widths")
async def get_gate_widths():
    widths = store.load_widths()
    return {
        "default_width_m": 2.0,
        "exits": [{"name": n, "width_m": widths.get(n)} for n in _exit_names()],
    }


@router.put("/gate-widths")
async def put_gate_widths(body: dict = Body(...)):
    names = set(_exit_names())
    widths = {k: v for k, v in (body.get("widths") or {}).items() if not names or k in names}
    try:
        saved = store.save_widths(widths)
    except (ValueError, TypeError) as e:
        raise HTTPException(status_code=422, detail=str(e)) from e
    return {"saved": saved}


@router.get("/trend-model")
async def get_trend_model(db: AsyncSession = Depends(get_db)):
    """What the learned trend model was trained on and how it did on clips it had not seen."""
    _, info = await _learned_trends(db)
    return info


@router.get("/accuracy")
async def get_accuracy():
    """Prediction-versus-reality check. Also notes what the cameras show right now."""
    if twin_store.metrics:
        try:
            sim = WhatIfSimulator(
                forecaster=ZoneGraphForecaster(twin_store.adjacency()), risk_engine=DCRSEngine()
            )
            store.record_snapshot(sim.live_scores(twin_store.metrics, twin_store.zone_meta_by_id()))
        except Exception:  # noqa: BLE001
            pass
    return store.accuracy()
