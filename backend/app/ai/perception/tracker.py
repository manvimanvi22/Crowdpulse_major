"""Lightweight multi-object person tracker.

Designed for *sparsely sampled* CCTV frames (stride 4+), where people move many pixels
between samples and the detector occasionally misses or hallucinates a box.

What it does (vs. a naive nearest-centroid matcher):
  * constant-velocity prediction, so a walking person is matched where they WILL be
  * optimal one-to-one assignment (Hungarian) on a combined IoU + distance cost
  * distance gate scaled by person size, so it works for near and far people alike
  * track confirmation: a new box must be seen in `min_hits` frames before it is
    reported, which removes one-frame false positives (poles, shadows, flicker)
  * lost tracks survive `max_lost` frames, so a briefly occluded person keeps their ID

Public API is unchanged: ``CentroidTracker.update(detections) -> list[Track]``.
"""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
from scipy.optimize import linear_sum_assignment

from app.ai.perception.detector import Detection


@dataclass
class Track:
    track_id: int
    bbox: list[float]
    confidence: float
    centroid: tuple[float, float]
    age: int = 1
    hits: int = 1
    time_since_update: int = 0
    # velocity of the box centre in px per *processed* frame (smoothed)
    velocity: tuple[float, float] = (0.0, 0.0)
    confirmed: bool = False
    _born_frame: int = field(default=0, repr=False)


def _centroid(bbox: list[float]) -> tuple[float, float]:
    x1, y1, x2, y2 = bbox
    return ((x1 + x2) / 2.0, (y1 + y2) / 2.0)


def _iou(a: list[float], b: list[float]) -> float:
    ax1, ay1, ax2, ay2 = a
    bx1, by1, bx2, by2 = b
    ix1, iy1 = max(ax1, bx1), max(ay1, by1)
    ix2, iy2 = min(ax2, bx2), min(ay2, by2)
    iw, ih = max(0.0, ix2 - ix1), max(0.0, iy2 - iy1)
    inter = iw * ih
    if inter <= 0:
        return 0.0
    area_a = max(0.0, ax2 - ax1) * max(0.0, ay2 - ay1)
    area_b = max(0.0, bx2 - bx1) * max(0.0, by2 - by1)
    return inter / (area_a + area_b - inter + 1e-9)


def _foot_point(bbox: list[float]) -> tuple[float, float]:
    x1, _, x2, y2 = bbox
    return ((x1 + x2) / 2.0, y2)


def _shift(bbox: list[float], dx: float, dy: float) -> list[float]:
    return [bbox[0] + dx, bbox[1] + dy, bbox[2] + dx, bbox[3] + dy]


class CentroidTracker:
    """Name kept for backwards compatibility with existing imports."""

    def __init__(
        self,
        max_lost: int = 15,
        iou_threshold: float = 0.2,
        dist_threshold: float = 80.0,
        min_hits: int = 2,
        gate_height_ratio: float = 0.9,
        velocity_smoothing: float = 0.6,
    ):
        # max_lost: processed frames a track may go unseen before deletion
        self.max_lost = max_lost
        # iou_threshold / dist_threshold: kept for API compatibility. dist_threshold is the
        # *minimum* matching radius in px; the real gate also grows with person height.
        self.iou_threshold = iou_threshold
        self.dist_threshold = dist_threshold
        self.min_hits = max(1, min_hits)
        self.gate_height_ratio = gate_height_ratio
        self.velocity_smoothing = velocity_smoothing
        self._next_id = 1
        self._frame = 0
        self.tracks: dict[int, Track] = {}

    # ------------------------------------------------------------------ matching
    def _predicted_box(self, tr: Track) -> list[float]:
        steps = tr.time_since_update + 1
        return _shift(tr.bbox, tr.velocity[0] * steps, tr.velocity[1] * steps)

    def _gate(self, tr: Track) -> float:
        h = max(1.0, tr.bbox[3] - tr.bbox[1])
        base = max(self.dist_threshold * 0.5, self.gate_height_ratio * h)
        # the longer a track has been lost, the wider we search for it
        return base * (1.0 + 0.35 * tr.time_since_update)

    def update(self, detections: list[Detection]) -> list[Track]:
        self._frame += 1
        det_boxes = [list(map(float, d.bbox)) for d in detections]
        det_conf = [float(d.confidence) for d in detections]
        track_ids = list(self.tracks.keys())

        matched_t: set[int] = set()
        matched_d: set[int] = set()

        if track_ids and det_boxes:
            big = 1e6
            cost = np.full((len(track_ids), len(det_boxes)), big, dtype=np.float64)
            for ti, tid in enumerate(track_ids):
                tr = self.tracks[tid]
                pred = self._predicted_box(tr)
                pc = _centroid(pred)
                gate = self._gate(tr)
                for di, db in enumerate(det_boxes):
                    dc = _centroid(db)
                    dist = float(np.hypot(pc[0] - dc[0], pc[1] - dc[1]))
                    iou = max(_iou(pred, db), _iou(tr.bbox, db))
                    if dist > gate and iou < self.iou_threshold:
                        continue  # physically implausible pairing
                    # lower is better: mix of distance (0..1 of gate) and overlap
                    cost[ti, di] = 0.6 * min(dist / gate, 1.5) + 0.4 * (1.0 - iou)
            rows, cols = linear_sum_assignment(cost)
            for r, c in zip(rows, cols):
                if cost[r, c] >= big:
                    continue
                tid = track_ids[r]
                self._apply(self.tracks[tid], det_boxes[c], det_conf[c])
                matched_t.add(tid)
                matched_d.add(c)

        # unmatched detections start tentative tracks
        for di, box in enumerate(det_boxes):
            if di not in matched_d:
                tid = self._start_track(box, det_conf[di])
                matched_t.add(tid)

        # age out tracks that were not matched this frame
        for tid in list(self.tracks.keys()):
            if tid in matched_t:
                continue
            tr = self.tracks[tid]
            tr.time_since_update += 1
            tr.age += 1
            # tentative tracks that miss a frame were noise -> drop immediately
            if not tr.confirmed or tr.time_since_update > self.max_lost:
                del self.tracks[tid]

        return [t for t in self.tracks.values() if t.time_since_update == 0 and t.confirmed]

    # ------------------------------------------------------------------ internals
    def _apply(self, tr: Track, box: list[float], conf: float) -> None:
        old_c = tr.centroid
        new_c = _centroid(box)
        steps = tr.time_since_update + 1
        raw_v = ((new_c[0] - old_c[0]) / steps, (new_c[1] - old_c[1]) / steps)
        a = self.velocity_smoothing
        tr.velocity = (
            a * raw_v[0] + (1 - a) * tr.velocity[0],
            a * raw_v[1] + (1 - a) * tr.velocity[1],
        )
        tr.bbox = box
        tr.confidence = conf
        tr.centroid = new_c
        tr.hits += 1
        tr.age += 1
        tr.time_since_update = 0
        if tr.hits >= self.min_hits:
            tr.confirmed = True

    def _start_track(self, box: list[float], conf: float) -> int:
        tid = self._next_id
        self._next_id += 1
        tr = Track(tid, box, conf, _centroid(box), _born_frame=self._frame)
        # During the first `min_hits` frames there is no history to confirm against, so
        # accept detections immediately (otherwise frame 1 would always report 0 people).
        tr.confirmed = self.min_hits <= 1 or self._frame <= self.min_hits
        self.tracks[tid] = tr
        return tid

    @staticmethod
    def foot_points(tracks: list[Track]) -> list[tuple[int, tuple[float, float], float]]:
        return [(t.track_id, _foot_point(t.bbox), t.confidence) for t in tracks]