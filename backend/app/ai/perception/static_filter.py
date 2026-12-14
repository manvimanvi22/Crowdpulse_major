"""Suppress *static* false-positive person detections (poles, signs, mannequins, statues).

Why: a person-shaped fixed object (e.g. a striped bollard) can be detected as "person" in many
frames at moderate confidence, sometimes above any sensible YOLO_CONF. But it has a giveaway:
it appears at the *same pixel position and size* again and again, with only mediocre
confidence. Real people either move, or - when standing still - are detected with high confidence.

Exception: if more than ``max_fixed_objects`` clusters qualify, the scene is a still crowd (seated
people), not a few stray objects, so only clusters with mean confidence < ``weak_conf`` are dropped.

Rule (all must hold for a cluster of detections to be dropped):
  * >= ``min_hits`` detections within a tiny radius and with near-identical box size
  * seen across a span of >= ``min_span`` sampled frames (not just a brief pause)
  * mean confidence < ``max_mean_conf``  (confidently-detected standing people are kept)

The filter needs the whole clip, so it runs on the full list of per-frame detections.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from app.ai.perception.detector import Detection


@dataclass
class _Cluster:
    cx: float
    cy: float
    w: float
    h: float
    members: list[tuple[int, int]] = field(default_factory=list)  # (frame_idx, det_idx)
    confs: list[float] = field(default_factory=list)

    def add(self, frame_i: int, det_i: int, cx: float, cy: float, w: float, h: float, conf: float) -> None:
        n = len(self.members)
        self.cx = (self.cx * n + cx) / (n + 1)
        self.cy = (self.cy * n + cy) / (n + 1)
        self.w = (self.w * n + w) / (n + 1)
        self.h = (self.h * n + h) / (n + 1)
        self.members.append((frame_i, det_i))
        self.confs.append(conf)


def _geom(d: Detection) -> tuple[float, float, float, float]:
    x1, y1, x2, y2 = d.bbox
    return (x1 + x2) / 2.0, (y1 + y2) / 2.0, max(1.0, x2 - x1), max(1.0, y2 - y1)


def suppress_static_detections(
    per_frame: list[list[Detection]],
    *,
    min_hits: int = 3,
    min_span: int = 10,
    max_mean_conf: float = 0.65,
    pos_tol_ratio: float = 0.06,
    size_tol_ratio: float = 0.15,
    max_fixed_objects: int = 4,
    weak_conf: float = 0.30,
) -> tuple[list[list[Detection]], int]:
    """Return (filtered detections per frame, number of detections removed)."""
    if len(per_frame) < min_span:
        return per_frame, 0  # clip too short to tell "static" from "paused"

    clusters: list[_Cluster] = []
    grid: dict[tuple[int, int], list[int]] = {}
    CELL = 24

    for fi, dets in enumerate(per_frame):
        for di, d in enumerate(dets):
            cx, cy, w, h = _geom(d)
            tol = max(2.0, pos_tol_ratio * h)
            gx, gy = int(cx // CELL), int(cy // CELL)
            best = None
            for ox in (-1, 0, 1):
                for oy in (-1, 0, 1):
                    for ci in grid.get((gx + ox, gy + oy), ()):
                        c = clusters[ci]
                        if abs(c.cx - cx) <= tol and abs(c.cy - cy) <= tol \
                                and abs(c.w - w) <= size_tol_ratio * c.w \
                                and abs(c.h - h) <= size_tol_ratio * c.h:
                            best = ci
                            break
                    if best is not None:
                        break
                if best is not None:
                    break
            if best is None:
                clusters.append(_Cluster(cx, cy, w, h))
                best = len(clusters) - 1
                grid.setdefault((gx, gy), []).append(best)
            # a cluster may only contain one detection per frame
            if any(m[0] == fi for m in clusters[best].members[-1:]):
                continue
            clusters[best].add(fi, di, cx, cy, w, h, float(d.confidence))

    candidates: list[_Cluster] = []
    for c in clusters:
        frames = [m[0] for m in c.members]
        if len(frames) < min_hits:
            continue
        if (max(frames) - min(frames)) < min_span:
            continue
        if (sum(c.confs) / len(c.confs)) >= max_mean_conf:
            continue
        candidates.append(c)

    # A few fixed look-alikes (poles, signs, statues) are removed as before. When MANY still "people" appear
    # together, they are a seated or queuing crowd (classroom, stadium seats), so keep them and only
    # remove the very weakest detections.
    if len(candidates) > max_fixed_objects:
        candidates = [c for c in candidates if (sum(c.confs) / len(c.confs)) < weak_conf]

    drop: set[tuple[int, int]] = set()
    for c in candidates:
        drop.update(c.members)

    if not drop:
        return per_frame, 0
    out = [[d for di, d in enumerate(dets) if (fi, di) not in drop] for fi, dets in enumerate(per_frame)]
    return out, len(drop)