"""Tests for static false-positive suppression and the confirmation tracker."""

from app.ai.perception.detector import Detection
from app.ai.perception.static_filter import suppress_static_detections
from app.ai.perception.tracker import CentroidTracker


def _box(cx, cy, w=47, h=108, conf=0.5):
    return Detection(bbox=[cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2], confidence=conf)


def test_fixed_pole_is_suppressed_but_walker_is_kept():
    frames = []
    for k in range(40):
        dets = [_box(75, 286, conf=0.35 + 0.02 * (k % 5))]       # pole: same spot, mediocre conf
        dets.append(_box(100 + 18 * k, 200 + 3 * k, 80, 150, 0.85))  # real person walking
        frames.append(dets)
    out, removed = suppress_static_detections(frames)
    assert removed == 40
    assert all(len(f) == 1 and f[0].confidence == 0.85 for f in out)


def test_confident_standing_person_is_kept():
    frames = [[_box(300, 300, 80, 170, 0.9)] for _ in range(40)]
    out, removed = suppress_static_detections(frames)
    assert removed == 0 and all(len(f) == 1 for f in out)


def test_short_clip_not_filtered():
    frames = [[_box(75, 286, conf=0.3)] for _ in range(5)]
    _, removed = suppress_static_detections(frames)
    assert removed == 0


def test_one_frame_false_positive_never_reported_by_tracker():
    tr = CentroidTracker()
    seen = set()
    for k in range(12):
        dets = [_box(100 + 30 * k, 200, 60, 140, 0.9)]
        if k == 6:
            dets.append(_box(500, 100, 40, 100, 0.45))  # flicker
        seen |= {t.track_id for t in tr.update(dets)}
    assert len(seen) == 1


def test_walker_keeps_same_id_across_a_missed_frame():
    tr = CentroidTracker()
    ids = set()
    for k in range(15):
        dets = [] if k in (6, 7) else [_box(60 + 45 * k, 220, 60, 140, 0.9)]
        ids |= {t.track_id for t in tr.update(dets)}
    assert len(ids) == 1