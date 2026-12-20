"""Gate widths, likely ranges, confidence and the prediction-versus-reality check."""
import sys
import uuid

import pytest

sys.path.insert(0, "tests/unit")
import test_what_if_explain as base  # noqa: E402

from app.ai.forecasting.zone_forecaster import ZoneGraphForecaster  # noqa: E402
from app.ai.simulation import store  # noqa: E402
from app.ai.simulation.flow_model import gate_capacity, walk_factor  # noqa: E402
from app.ai.simulation.what_if import WhatIfSimulator  # noqa: E402
from app.domain.entities.crowd import SimulationScenario  # noqa: E402


def _sim(widths=None):
    adj = {base.IDS[c]: [base.IDS[a] for a in z["adj"]] for c, z in base.ZONES.items()}
    return WhatIfSimulator(ZoneGraphForecaster(adj), gate_widths=widths)


def _run(widths=None, **kw):
    return _sim(widths).run(scenario=SimulationScenario(name="t", **kw), base_metrics=base._metrics(), zone_meta=base.META)


def test_published_values():
    assert gate_capacity(2.0) == pytest.approx(156.0)
    assert gate_capacity(None) == gate_capacity(2.0)
    assert walk_factor(0.5) > 0.9 and walk_factor(2.0) < 0.5 and walk_factor(5.0) < 0.1


def test_every_zone_has_a_range_that_contains_the_prediction():
    r = _run(close_exits=["Gate-C"])
    for z in r.zone_risks:
        assert z["low"] <= z["dcrs"] + 0.11 and z["high"] >= z["dcrs"] - 0.11
    c = next(z for z in r.zone_risks if z["zone_code"] == "C")
    assert c["high"] - c["low"] > 10  # emergency point is sensitive to the assumed numbers


def test_confidence_is_low_without_widths_and_medium_with_them():
    assert _run(close_exits=["Gate-C"]).confidence == "low"
    widths = {e: 2.0 for z in base.ZONES.values() for e in z["exits"]}
    r = _run(widths, close_exits=["Gate-C"])
    assert r.confidence == "medium"


def test_known_widths_narrow_the_range():
    widths = {e: 2.0 for z in base.ZONES.values() for e in z["exits"]}
    a, b = _run(close_exits=["Gate-C"]), _run(widths, close_exits=["Gate-C"], horizon_minutes=10)
    spread = lambda r: sum(z["high"] - z["low"] for z in r.zone_risks)  # noqa: E731
    assert spread(b) <= spread(a)


def test_wider_gates_mean_less_queueing():
    from app.ai.simulation.flow_model import ZoneSim, simulate

    zones = {"a": ZoneSim("A", 200, 600, ["g"], [])}
    _, q_narrow, _ = simulate(zones, set(), 10, capacity={"g": gate_capacity(0.5)}, leave_scale=30)
    _, q_wide, _ = simulate(zones, set(), 10, capacity={"g": gate_capacity(6.0)}, leave_scale=30)
    assert q_narrow["a"] > q_wide["a"] == 0.0


def test_gate_widths_reach_the_simulator():
    sim = _sim({"Gate-B": 3.0, "Gate-C": 0.0})
    assert sim.gate_widths == {"Gate-B": 3.0}  # zero or missing widths fall back to the default


def test_zone_risks_list_all_exits():
    r = _run(close_exits=["Gate-C"])
    c = next(z for z in r.zone_risks if z["zone_code"] == "C")
    assert c["exits"] == ["Gate-C"] and c["exits_effective"] == []


def test_widths_store_validates(tmp_path, monkeypatch):
    monkeypatch.setattr(store, "DATA_DIR", tmp_path)
    monkeypatch.setattr(store, "WIDTHS_FILE", tmp_path / "w.json")
    assert store.save_widths({"Gate-A": 3, "Gate-B": ""}) == {"Gate-A": 3.0}
    assert store.load_widths() == {"Gate-A": 3.0}
    with pytest.raises(ValueError):
        store.save_widths({"Gate-A": 0.1})


def test_accuracy_matches_prediction_with_later_reading(tmp_path, monkeypatch):
    monkeypatch.setattr(store, "DATA_DIR", tmp_path)
    monkeypatch.setattr(store, "LOG_FILE", tmp_path / "log.jsonl")
    store.record_prediction(10, {"A": 30.0, "B": 50.0}, now=1000)
    store.record_snapshot({"A": 34.0, "B": 45.0}, now=1000 + 600 + 20)
    store.record_prediction(10, {"A": 99.0}, now=5000)  # not due yet
    acc = store.accuracy(now=1000 + 700)
    assert acc["matched"] == 2 and acc["mean_error"] == pytest.approx(4.5)
    assert acc["within_10"] == 100
    assert store.accuracy(now=1000 + 100)["matched"] == 0
