"""The after-action report must be built only from saved analysis results."""
from app.ai.reporting.run_facts import facts_from_runs, facts_to_markdown


def _run(name, t, zone, dcrs, count=25, tracks=28, other=None):
    risk = {zone: {"dcrs": dcrs, "density": 0.4, "mean_speed": 0.9, "opposing_flow": 0.18}}
    if other:
        risk.update(other)
    return {
        "name": name, "created_at": t,
        "summary": {"duration_sec": 38, "frames_processed": 100, "max_count": count, "unique_tracks": tracks,
                    "zone_summary": {zone: {}}, "risk_by_zone": risk},
        "timeline": [{"time_sec": i, "count": min(count, i)} for i in range(39)],
    }


def _f(runs, **kw):
    return facts_from_runs(runs, venue_name="Aether Arena", all_zone_codes=list("ABCD"), **kw)


def test_calm_run_has_no_hotspots_and_says_so():
    f = _f([_run("a.mp4", 1000, "C", 19.6)])
    assert f["headline"] == "A calm run." and f["hotspots"] == []
    assert "No zone reached Elevated" in f["summary"]
    assert f["peak"]["risk"] == 19.6 and f["peak"]["zone"] == "C"
    assert f["zones_not_analysed"] == ["A", "B", "D"]


def test_hotspot_only_when_elevated_or_above():
    f = _f([_run("a.mp4", 1000, "B", 72.0), _run("b.mp4", 1010, "C", 45.0), _run("c.mp4", 1020, "D", 12.0)])
    assert f["hotspots"] == ["B", "C"] and f["headline"] == "High risk."


def test_a_zone_uses_its_own_clip_not_other_zones_state():
    # clip for zone C also carries zone A's earlier reading; it must not become A's result
    f = _f([_run("c.mp4", 1000, "C", 20.0, other={"A": {"dcrs": 90.0}})])
    assert [z["zone"] for z in f["zones"]] == ["C"] and f["peak"]["risk"] == 20.0


def test_busiest_moment_and_chart_come_from_the_timeline():
    f = _f([_run("a.mp4", 1000, "C", 19.6, count=25)])
    assert f["chart"]["busiest"]["count"] == 25 and f["chart"]["busiest"]["time"] == "0:25"
    assert f["chart"]["points"][-1]["count"] == 25 and len(f["chart"]["points"]) <= 61


def test_old_runs_outside_the_session_are_left_out_and_latest_clip_wins():
    old = _run("old.mp4", 1000, "A", 90.0)
    new1 = _run("same.mp4", 100000, "C", 10.0)
    new2 = _run("same.mp4", 100100, "C", 30.0)
    f = _f([old, new1, new2])
    assert [c["name"] for c in f["clips"]] == ["same.mp4"] and f["peak"]["risk"] == 30.0


def test_events_only_from_real_alerts_and_decisions():
    f = _f([_run("a.mp4", 1000, "C", 19.6)])
    assert f["events"] == []
    f = _f([_run("a.mp4", 1000, "C", 19.6)], alerts=[{"zone_code": "C", "band": "yellow", "dcrs": 41.0, "created_at": 1000}],
           decisions=["Zone C: Open Gate-C [accepted] by op"])
    assert len(f["events"]) == 2 and "Zone C YELLOW alert" in f["events"][0]["text"]


def test_no_runs_says_nothing_to_report():
    f = _f([])
    assert f["headline"] == "No analysis yet." and f["totals"]["clips"] == 0 and f["peak"]["risk"] is None
    md = facts_to_markdown(f)
    assert "nothing to report" in md and "Placeholder" not in md


def test_markdown_labels_measured_and_guidance():
    md = facts_to_markdown(_f([_run("a.mp4", 1000, "C", 19.6)]))
    assert "(measured)" in md and "Standard guidance (not from this run)" in md and "peak_dcrs" not in md


def _batch(name, t, zone, count, density):
    return {"name": name, "created_at": t, "zone": zone, "count": count, "density": density,
            "processed_frames": 50, "mean_speed": 0.8, "opposing_flow": 0.2}


def test_upload_page_clips_are_reported_with_their_zone_risk_and_no_made_up_fields():
    f = _f([], batch_items=[_batch("gate.mp4", 1000, "A", 14, 0.06)], twin_risk={"A": {"dcrs": 14.4}})
    c = f["clips"][0]
    assert c["zones"] == ["A"] and c["max_count"] == 14 and c["peak_risk"] == 14.4
    assert c["unique_tracks"] is None and c["duration_sec"] is None
    assert f["totals"]["unique_people"] is None and f["chart"] is None
    assert f["zones"][0]["density"] == 0.06 and f["peak"]["zone"] == "A"
    md = facts_to_markdown(f)
    assert "n/a" in md and "gate.mp4" in md


def test_batch_clip_without_a_risk_score_is_not_given_one():
    f = _f([], batch_items=[_batch("gate.mp4", 1000, "A", 14, 0.06)], twin_risk={})
    assert f["clips"][0]["peak_risk"] is None and f["peak"]["risk"] is None
    assert "no risk score was recorded" in f["summary"]


def test_runs_and_upload_clips_are_combined():
    f = _f([_run("a.mp4", 1000, "C", 19.6)], batch_items=[_batch("gate.mp4", 1010, "A", 14, 0.06)], twin_risk={"A": {"dcrs": 14.4}})
    assert {c["name"] for c in f["clips"]} == {"a.mp4", "gate.mp4"} and f["totals"]["unique_people"] == 28
    assert f["totals"]["most_people"] == 25


def test_only_the_newest_upload_clip_of_a_zone_gets_the_zone_risk():
    f = _f([], batch_items=[_batch("old.mp4", 1000, "A", 6, 0.02), _batch("new.mp4", 1010, "A", 18, 0.07)],
           twin_risk={"A": {"dcrs": 13.3}})
    by = {c["name"]: c for c in f["clips"]}
    assert by["new.mp4"]["peak_risk"] == 13.3 and by["old.mp4"]["peak_risk"] is None
