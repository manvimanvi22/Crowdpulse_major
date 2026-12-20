"""The learned trend must help only when it beats 'no change' on clips it did not see."""
import numpy as np

from app.ai.forecasting import trend_model as tm


def _tl(counts_by_zone, seed_note=0):
    n = len(next(iter(counts_by_zone.values())))
    return [{"time_sec": i / 6, "count": int(sum(v[i] for v in counts_by_zone.values())),
             "zone_counts": {z: float(v[i]) for z, v in counts_by_zone.items()}} for i in range(n)]


def _trending_clip(rate, base=20, n=120):
    t = np.arange(n)
    return _tl({"A": base * (1 + rate) ** (t / 20), "B": base * 0.5 * (1 + rate) ** (t / 20)}, seed_note=rate)


def _noisy_clip(seed, n=120):
    rng = np.random.default_rng(seed)
    return _tl({"A": 20 + rng.normal(0, 3, n), "B": 10 + rng.normal(0, 2, n)})


def test_needs_more_than_one_clip():
    m = tm.train([_trending_clip(0.05)])
    assert not m["active"] and "at least" in m["reason"]


def test_same_clip_twice_counts_once():
    c = _trending_clip(0.05)
    assert tm.train([c, list(c)])["clips"] == 1


def test_learns_momentum_when_counts_keep_rising():
    clips = [_trending_clip(r, base=b) for r, b in [(0.20, 20), (0.35, 40), (0.10, 30), (0.28, 25)]]
    m = tm.train(clips)
    assert m["active"] and m["slope"] > 0
    assert m["error_model"] < m["error_baseline"]
    rising = tm.zone_series(_trending_clip(0.3))["A"]
    assert tm.growth(m, rising) > 0


def test_switched_off_when_it_cannot_beat_no_change():
    m = tm.train([_noisy_clip(s) for s in range(5)])
    assert (not m["active"]) or m["error_model"] < m["error_baseline"]
    if not m["active"]:
        assert m["slope"] == 0.0 and m["intercept"] == 0.0
        assert tm.growth(m, tm.zone_series(_noisy_clip(9))["A"]) == 0.0


def test_growth_is_capped():
    m = {"active": True, "slope": 50.0, "intercept": 1.0}
    s = tm.zone_series(_trending_clip(0.5))["A"]
    assert abs(tm.growth(m, s)) <= tm.MAX_GROWTH + 1e-9


def test_trend_changes_the_what_if_forecast():
    import test_what_if_explain as t
    from app.ai.forecasting.zone_forecaster import ZoneGraphForecaster
    from app.ai.simulation.what_if import WhatIfSimulator
    from app.domain.entities.crowd import SimulationScenario
    adj = {t.IDS[c]: [t.IDS[a] for a in z["adj"]] for c, z in t.ZONES.items()}

    def go(trends):
        sim = WhatIfSimulator(ZoneGraphForecaster(adj), trends=trends)
        return sim.run(scenario=SimulationScenario(name="x", horizon_minutes=10), base_metrics=t._metrics(), zone_meta=t.META)

    a, b = go({}), go({"B": 0.08})
    pa = {r["minute"]: r["people"] for r in a.timeline["B"]}
    pb = {r["minute"]: r["people"] for r in b.timeline["B"]}
    assert pb[10] > pa[10] * 1.1            # more people because the learned trend says so
    assert [r["minute"] for r in a.timeline["A"]] == list(range(11))
    assert pa[0] == pb[0]                   # minute 0 is what the cameras show
