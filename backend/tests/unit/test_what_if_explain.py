"""What-if explanations must match the numbers and say the real cause."""
import uuid

import pytest

from app.ai.forecasting.zone_forecaster import ZoneGraphForecaster
from app.ai.simulation.what_if import WhatIfSimulator
from app.domain.entities.crowd import SimulationScenario, ZoneMetrics

ZONES = {
    "A": dict(area=250, exits=["Gate-A", "Gate-B"], adj=["B", "C"], dens=1.6, ing=True),
    "B": dict(area=400, exits=["Gate-B", "Gate-C"], adj=["A", "C", "D"], dens=2.4, ing=False),
    "C": dict(area=180, exits=["Gate-C"], adj=["A", "B", "D"], dens=1.2, ing=False),
    "D": dict(area=300, exits=["Gate-D", "Gate-E"], adj=["B", "C"], dens=0.9, ing=False),
}
IDS = {c: str(uuid.uuid4()) for c in ZONES}
META = {IDS[c]: {"code": c, "area_m2": z["area"], "exits": z["exits"], "adjacent": z["adj"], "is_ingress": z["ing"]} for c, z in ZONES.items()}


def _metrics():
    return {
        IDS[c]: ZoneMetrics(zone_id=uuid.UUID(IDS[c]), timestamp=0, count=int(z["dens"] * z["area"]), density=z["dens"],
                            mean_speed=1.0, opposing_flow=0.2, group_cohesion=0.3, abnormal_motion=0.1,
                            exit_pressure=0.3, time_prior=0.5)
        for c, z in ZONES.items()
    }


def _run(**kw):
    adj = {IDS[c]: [IDS[a] for a in z["adj"]] for c, z in ZONES.items()}
    sim = WhatIfSimulator(ZoneGraphForecaster(adj))
    return sim.run(scenario=SimulationScenario(name="t", **kw), base_metrics=_metrics(), zone_meta=META)


def _by_zone(result):
    return {e["zone_code"]: e for e in result.explanations}


def test_numbers_in_explanations_match_the_zone_scores():
    r = _run(close_exits=["Gate-C"])
    risks = {z["zone_code"]: z for z in r.zone_risks}
    for code, e in _by_zone(r).items():
        assert e["after"] == pytest.approx(risks[code]["dcrs"], abs=0.06)
        assert e["before"] == pytest.approx(risks[code]["before"], abs=0.06)


def test_closing_a_zones_only_exit_is_explained_as_exits_not_crowding():
    e = _by_zone(_run(close_exits=["Gate-C"]))["C"]
    assert any("only exit" in c for c in e["causes"])
    assert "not from crowding" in e["summary"]
    assert e["drivers"][0]["feature"] == "emergency_flag"


def test_zone_that_loses_one_of_two_exits_says_so_and_names_arrivals():
    e = _by_zone(_run(close_exits=["Gate-C"]))["B"]
    assert any("1 of its 2 exits" in c for c in e["causes"])
    assert "extra people arriving" in e["summary"]


def test_rain_is_explained_by_weather_and_slower_walking():
    e = _by_zone(_run(rainfall_mm_h=20))["B"]
    assert any("Rain" in c for c in e["causes"])
    assert {d["feature"] for d in e["drivers"]} <= {"weather_factor", "speed_drop"}


def test_shares_are_sensible_and_nothing_is_said_when_nothing_changes():
    r = _run()
    assert r.dcrs_delta == 0
    for e in r.explanations:  # only zones already at Elevated or above are listed, with no cause lines
        assert e["causes"] == []
        assert "→" not in e["headline"]
    r2 = _run(close_exits=["Gate-B"])
    for e in r2.explanations:
        assert 0.0 < sum(d["share"] for d in e["drivers"]) <= 1.01


def test_assumptions_say_the_trend_is_not_learned_without_clips():
    r = _run(close_exits=["Gate-C"], rainfall_mm_h=5)
    text = " ".join(r.assumptions)
    assert "not learned yet" in text and "closed exit" in text and "Rain" in text


def _after(r):
    return {z["zone_code"]: z["dcrs"] for z in r.zone_risks}


def test_flow_model_keeps_every_person():
    from app.ai.simulation.flow_model import ZoneSim, simulate
    zs = {"a": ZoneSim("A", 100, 1000, ["g1"], ["b"]), "b": ZoneSim("B", 300, 100, ["g2"], ["a"])}
    z, _, _ = simulate(zs, {"g1"}, 10)
    assert sum(v.people for v in z.values()) <= 1100 + 1e-6
    assert z["b"].people > 100 * 0.7  # B received people from A


def test_look_ahead_time_now_matters():
    r5, r30 = _run(close_exits=["Gate-C"], horizon_minutes=5), _run(close_exits=["Gate-C"], horizon_minutes=30)
    assert _after(r5)["C"] != pytest.approx(_after(r30)["C"], abs=3.0)


def test_a_spare_exit_means_little_change():
    base = _after(_run())
    closed = _after(_run(close_exits=["Gate-D"]))
    assert abs(closed["D"] - base["D"]) < 2.0


def test_nearly_empty_venue_is_not_an_emergency():
    r = _run(close_exits=["Gate-C"])
    assert _after(r)["C"] > 40  # a full zone with no exit is risky
    # same scenario, tiny crowd
    tiny = {k: v.model_copy(update={"density": v.density * 0.1, "count": int(v.count * 0.1)}) for k, v in _metrics().items()}
    adj = {IDS[c]: [IDS[a] for a in z["adj"]] for c, z in ZONES.items()}
    r2 = WhatIfSimulator(ZoneGraphForecaster(adj)).run(
        scenario=SimulationScenario(name="t", close_exits=["Gate-C"]), base_metrics=tiny, zone_meta=META)
    assert _after(r2)["C"] < 30


def test_no_scenario_changes_nothing():
    r = _run()
    assert r.dcrs_delta == 0
    assert all(z["dcrs"] == z["before"] for z in r.zone_risks)

