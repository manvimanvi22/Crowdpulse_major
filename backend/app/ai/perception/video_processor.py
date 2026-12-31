"""Process CCTV video into person-count + per-zone tracked analytics."""

from __future__ import annotations

import dataclasses

import logging
import math
import queue
import threading
import subprocess
import time
from contextlib import contextmanager
from dataclasses import asdict, dataclass, field
from pathlib import Path

import cv2
import numpy as np

from app.ai.perception.analytics import TrackSample, compute_zone_analytics
from app.ai.perception.detector import PersonDetector, get_person_detector
from app.ai.perception.identity import Obs, resolve_identities
from app.ai.perception.reid import AppearanceEmbedder
from app.ai.perception.static_filter import suppress_static_detections
from app.ai.perception.density_counter import ClipDetail, get_density_counter, heatmap_overlay, resize_density
from app.core.config import settings
from app.ai.perception.tracker import CentroidTracker, Track
from app.ai.perception.zone_assigner import ZoneAssigner, ZoneDef, zones_from_venue_dict

logger = logging.getLogger(__name__)


@dataclass
class TimelinePoint:
    frame_index: int
    time_sec: float
    count: int
    avg_confidence: float
    zone_counts: dict[str, int] = field(default_factory=dict)
    active_tracks: int = 0
    mean_speed: float = 0.0
    opposing_flow: float = 0.0
    low_light: bool = False


@dataclass
class VideoDetectionResult:
    engine: str
    backend: str
    tracker: str
    fps: float
    frame_count: int
    frames_processed: int
    frame_stride: int
    duration_sec: float
    max_count: int
    avg_count: float
    timeline: list[TimelinePoint]
    sample_boxes: list[dict]
    zone_summary: dict[str, dict]
    unique_tracks: int
    zone_analytics: dict[str, dict]
    annotated_path: str | None = None
    preview_path: str | None = None
    dark_frames: int = 0


def _too_dark(frame: np.ndarray) -> bool:
    """True when a frame is so dark that people cannot be seen (stage lights off, night with no light).
    Only used to leave such frames out of averages; it never changes a count."""
    g = cv2.cvtColor(cv2.resize(frame, (160, 90), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY)
    return float(g.mean()) < 6.0 and float(np.percentile(g, 95)) < 30.0


def _draw_detections(
    frame: np.ndarray,
    active: list[Track],
    *,
    frame_count: int,
    unique_so_far: int,
) -> np.ndarray:
    """Draw numbered person boxes + live count banner for operator proof."""
    out = frame.copy()
    h, w = out.shape[:2]
    for t in active:
        x1, y1, x2, y2 = [int(v) for v in t.bbox]
        x1, y1 = max(0, x1), max(0, y1)
        x2, y2 = min(w - 1, x2), min(h - 1, y2)
        color = (0, 180, 80)
        cv2.rectangle(out, (x1, y1), (x2, y2), color, 2)
    # labels last, so a neighbour's box never covers somebody's ID, and moved up where two would overlap
    placed: list[tuple[int, int, int, int]] = []
    for t in sorted(active, key=lambda t: -t.bbox[1]):
        x1, y1, x2, y2 = [int(v) for v in t.bbox]
        x1, y1 = max(0, x1), max(0, y1)
        label = f"#{t.track_id}"
        conf = f"{t.confidence:.2f}"
        (tw, th), _ = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, 0.6, 2)
        ty = max(36 + th + 8, y1 - 8)  # stay below the banner
        x1 = min(x1, w - tw - 8)
        for _ in range(4):
            hit = [p for p in placed if x1 < p[2] and x1 + tw + 8 > p[0] and ty - th - 6 < p[3] and ty + 2 > p[1]]
            if not hit:
                break
            up = min(p[1] for p in hit) - 4
            if up - th - 6 < 36:
                break
            ty = up
        placed.append((x1, ty - th - 6, x1 + tw + 8, ty + 2))
        cv2.rectangle(out, (x1, ty - th - 6), (x1 + tw + 8, ty + 2), color, -1)
        cv2.putText(out, label, (x1 + 4, ty - 2), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (255, 255, 255), 2)
        cv2.putText(out, conf, (max(0, int(t.bbox[0])), min(h - 4, y2 + 16)), cv2.FONT_HERSHEY_SIMPLEX, 0.45, color, 1)

    banner = f"CrowdPulse  |  People in frame: {frame_count}  |  Unique people: {unique_so_far}"
    cv2.rectangle(out, (0, 0), (w, 36), (20, 40, 70), -1)
    cv2.putText(out, banner, (12, 24), cv2.FONT_HERSHEY_SIMPLEX, 0.65, (255, 255, 255), 2)
    return out


MAX_DETECT_SIDE = 1920  # keep more pixels so tiled detection can see small people


def _ffmpeg_exe() -> str | None:
    try:
        import imageio_ffmpeg

        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:  # noqa: BLE001
        return None


def transcode_to_h264(src: Path, dest: Path, *, fps: float | None = None, timeout: int = 600) -> bool:
    """Transcode any CCTV codec (H.265/MJPEG/etc.) to H.264 MP4 OpenCV + browsers can read."""
    ffmpeg = _ffmpeg_exe()
    if not ffmpeg:
        logger.warning("imageio-ffmpeg not installed — cannot transcode CCTV clip")
        return False
    src = Path(src)
    dest = Path(dest)
    dest.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        ffmpeg,
        "-y",
        "-i",
        str(src),
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        "-an",
    ]
    if fps is not None:
        cmd.extend(["-r", str(max(2.0, fps))])
    cmd.append(str(dest))
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
        if proc.returncode != 0 or not dest.exists() or dest.stat().st_size < 1000:
            logger.warning("H.264 transcode failed: %s", (proc.stderr or "")[-400:])
            dest.unlink(missing_ok=True)
            return False
        return True
    except Exception as exc:  # noqa: BLE001
        logger.warning("H.264 transcode error: %s", exc)
        dest.unlink(missing_ok=True)
        return False


def ensure_opencv_readable(path: Path) -> Path:
    """Open a real CCTV file; if OpenCV fails (H.265, odd container), transcode then retry."""
    path = Path(path)
    cap = cv2.VideoCapture(str(path))
    opened = cap.isOpened()
    ok, frame = (False, None)
    if opened:
        ok, frame = cap.read()
    cap.release()
    if opened and ok and frame is not None:
        return path

    dest = path.with_name(f"{path.stem}_readable.mp4")
    logger.info("OpenCV could not read %s — transcoding to H.264", path.name)
    if not transcode_to_h264(path, dest):
        raise ValueError(
            f"Cannot open CCTV video (unsupported codec or corrupt): {path.name}. "
            "Try exporting the clip as H.264 MP4."
        )
    cap2 = cv2.VideoCapture(str(dest))
    ok2 = cap2.isOpened()
    grabbed, frame2 = cap2.read() if ok2 else (False, None)
    cap2.release()
    if not ok2 or not grabbed or frame2 is None:
        raise ValueError(f"Transcoded file still unreadable: {dest.name}")
    return dest


def _maybe_downscale(frame: np.ndarray) -> np.ndarray:
    h, w = frame.shape[:2]
    side = max(h, w)
    if side <= MAX_DETECT_SIDE:
        return frame
    scale = MAX_DETECT_SIDE / float(side)
    nw, nh = max(2, int(w * scale)), max(2, int(h * scale))
    nw, nh = nw - (nw % 2), nh - (nh % 2)
    return cv2.resize(frame, (nw, nh), interpolation=cv2.INTER_AREA)


def transcode_browser_mp4(src: Path, *, fps: float = 4.0) -> Path | None:
    """Re-encode OpenCV mp4v → H.264 so Chrome/Edge can play it."""
    src = Path(src)
    if not src.exists():
        return None
    tmp = src.with_name(src.stem + "_h264.mp4")
    if not transcode_to_h264(src, tmp, fps=fps, timeout=300):
        return None
    try:
        src.unlink(missing_ok=True)
        tmp.replace(src)
        logger.info("Annotated video transcoded to H.264 path=%s", src.name)
        return src
    except Exception as exc:  # noqa: BLE001
        logger.warning("H.264 transcode error: %s", exc)
        tmp.unlink(missing_ok=True)
        return None


# --------------------------------------------------------------------------- dense-crowd mode
def _zone_label_map(assigner: ZoneAssigner, w: int, h: int) -> np.ndarray:
    """Zone index per pixel (first matching zone wins, outside -> nearest zone centroid)."""
    zones = assigner.zones
    label = np.full((h, w), -1, dtype=np.int16)
    sx = (assigner.max_x - assigner.min_x) or 1.0
    sy = (assigner.max_y - assigner.min_y) or 1.0
    for i in range(len(zones) - 1, -1, -1):  # reverse: earlier zones overwrite later ones
        pts = np.array(
            [[(vx - assigner.min_x) / sx * w, (vy - assigner.min_y) / sy * h] for vx, vy in zones[i].polygon],
            dtype=np.int32,
        )
        cv2.fillPoly(label, [pts], i)
    if (label < 0).any():
        cents = np.array(
            [[(sum(p[0] for p in z.polygon) / len(z.polygon) - assigner.min_x) / sx * w,
              (sum(p[1] for p in z.polygon) / len(z.polygon) - assigner.min_y) / sy * h] for z in zones]
        )
        yy, xx = np.nonzero(label < 0)
        d = (xx[:, None] - cents[None, :, 0]) ** 2 + (yy[:, None] - cents[None, :, 1]) ** 2
        label[yy, xx] = np.argmin(d, axis=1)
    return label


def _remove_camera_motion(flow: np.ndarray) -> np.ndarray:
    h, w = flow.shape[:2]
    ys, xs = np.mgrid[h // 24: h: max(2, h // 12), w // 24: w: max(2, w // 20)]
    pts = np.stack([xs.ravel(), ys.ravel()], axis=1).astype(np.float32)
    vec = flow[ys.ravel(), xs.ravel()].astype(np.float32)
    try:
        M, inl = cv2.estimateAffinePartial2D(pts, pts + vec, method=cv2.RANSAC, ransacReprojThreshold=0.6)
    except cv2.error:
        M = None
    if M is None:
        out = flow.copy()
        out[..., 0] -= float(np.median(flow[..., 0]))
        out[..., 1] -= float(np.median(flow[..., 1]))
        return out
    gx, gy = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))
    cam_x = M[0, 0] * gx + M[0, 1] * gy + M[0, 2] - gx
    cam_y = M[1, 0] * gx + M[1, 1] * gy + M[1, 2] - gy
    out = flow.copy()
    out[..., 0] -= cam_x
    out[..., 1] -= cam_y
    return out


def _flow_stats(gray_a: np.ndarray, gray_b: np.ndarray, den_small: np.ndarray, label_small: np.ndarray,
                n_zones: int, dt: float, scale_to_work: float, pixels_per_meter: float = 25.0):
    """Crowd motion between two frames via dense optical flow, weighted by where people are.

    Returns (overall_speed_mps, overall_opposing, [per-zone (speed, opposing, weight)])."""
    flow = cv2.calcOpticalFlowFarneback(gray_a, gray_b, None, 0.5, 3, 15, 3, 5, 1.2, 0)
    w = np.clip(den_small, 0.0, None)
    # Camera motion (pan, tilt, zoom, rotation) moves the WHOLE picture coherently, a crowd does not.
    # Fit one global similarity transform (translation + rotation + scale) to the flow field with
    # RANSAC and subtract it, so only motion that differs from the camera's remains.
    flow = _remove_camera_motion(flow)
    mag = np.hypot(flow[..., 0], flow[..., 1])
    ang = np.arctan2(flow[..., 1], flow[..., 0])
    spd = np.clip(mag * scale_to_work / max(dt, 1e-3) / pixels_per_meter, 0.0, 3.5)

    def agg(mask: np.ndarray):
        ww = w[mask]
        tot = float(ww.sum())
        if tot <= 1e-9:
            return 0.0, 0.0, 0.0
        sp = float((spd[mask] * ww).sum() / tot)
        moving = mag[mask] > 0.12
        wm = ww[moving]
        if wm.sum() <= 1e-9:
            return sp, 0.0, tot
        a = ang[mask][moving]
        R = float(np.hypot((np.cos(a) * wm).sum(), (np.sin(a) * wm).sum()) / wm.sum())
        # random jitter in a motionless crowd has random directions; only call it 'opposing flow'
        # when the crowd is actually moving (speed above ~0.3 m/s)
        return sp, float(np.clip(1.0 - R, 0.0, 1.0)) * float(np.clip(sp / 0.3, 0.0, 1.0)), tot

    overall = agg(np.ones_like(w, dtype=bool))
    per_zone = [agg(label_small == i) for i in range(n_zones)]
    return overall[0], overall[1], per_zone


def _draw_density(frame: np.ndarray, den: np.ndarray, total: float, zone_counts: dict[str, float],
                  assigner: ZoneAssigner | None) -> np.ndarray:
    out = heatmap_overlay(frame, den)
    h, w = out.shape[:2]
    if assigner is not None:
        sx = (assigner.max_x - assigner.min_x) or 1.0
        sy = (assigner.max_y - assigner.min_y) or 1.0
        for z in assigner.zones:
            pts = np.array([[(vx - assigner.min_x) / sx * w, (vy - assigner.min_y) / sy * h] for vx, vy in z.polygon],
                           dtype=np.int32)
            cv2.polylines(out, [pts], True, (255, 255, 255), 2)
            cx, cy = int(pts[:, 0].mean()), int(pts[:, 1].mean())
            label = f"{z.code}: {int(round(zone_counts.get(z.code, 0)))}"
            (tw, th), _ = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, 0.9, 2)
            cv2.rectangle(out, (cx - tw // 2 - 6, cy - th - 8), (cx + tw // 2 + 6, cy + 8), (20, 20, 20), -1)
            cv2.putText(out, label, (cx - tw // 2, cy), cv2.FONT_HERSHEY_SIMPLEX, 0.9, (255, 255, 255), 2, cv2.LINE_AA)
    banner = f"CrowdPulse | Estimated people: {int(round(total)):,} | Density-map counting"
    cv2.rectangle(out, (0, 0), (w, 34), (30, 60, 100), -1)
    cv2.putText(out, banner, (10, 24), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 255, 255), 2, cv2.LINE_AA)
    return out


def _choose_count_mode(cap: cv2.VideoCapture, total: int, mode: str, width: int, height: int, clip=None):
    """Return (use_density, counter). 'auto' probes a few frames and switches when the crowd is dense."""
    mode = (mode or "auto").lower()
    if mode == "detect":
        return False, None
    try:
        counter = get_density_counter()
    except Exception as exc:  # weights missing / no internet / torch problem
        logger.warning("pipeline.mode density counter unavailable (%s) -> using person detection", exc)
        return False, None
    if mode == "density":
        return True, counter
    # auto: probe at 25%, 50%, 75% of the clip
    estimates: list[float] = []
    frames: list[np.ndarray] = []
    for frac in (0.25, 0.5, 0.75):
        if total > 0:
            cap.set(cv2.CAP_PROP_POS_FRAMES, int(total * frac))
        ok, f = cap.read()
        if not ok or f is None:
            continue
        small = _maybe_downscale(f)
        n, _ = counter.estimate(small, clip)
        estimates.append(n)
        frames.append(small)
        if total <= 0:
            break
    cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
    if not estimates:
        return False, None
    est = float(np.median(estimates))
    use = est >= settings.density_switch_count
    det_median = None
    if not use and est >= settings.density_check_min_count:
        # Medium crowd: the person detector misses people in top-down / wide shots.
        # Run it on the same frames; if it sees far fewer people than the density
        # counter, trust the density counter.
        try:
            det = get_person_detector()
            det_counts = [len(det.detect(f)) for f in frames]
            det_median = float(np.median(det_counts))
            use = det_median < settings.density_detector_ratio * est
        except Exception as exc:
            logger.warning("pipeline.mode detector cross-check failed (%s)", exc)
    logger.info("pipeline.mode auto probe estimates=%s median=%.0f detector=%s threshold=%s -> %s",
                [int(e) for e in estimates], est, det_median, settings.density_switch_count,
                "DENSITY" if use else "detect")
    return use, counter if use else None


class _PrefetchCap:
    """Drop-in `read()` that decodes frames in a background thread, so decoding overlaps with detection."""

    def __init__(self, cap: cv2.VideoCapture, depth: int = 4) -> None:
        self._cap = cap
        self._q: queue.Queue = queue.Queue(maxsize=depth)
        self._stop = threading.Event()
        self._pending = None
        self._t = threading.Thread(target=self._run, daemon=True)
        self._t.start()

    GIVE_UP_TRIES = 300  # 0.2 s each, so about 60 s

    def _put(self, item) -> bool:
        for _ in range(self.GIVE_UP_TRIES):  # stop waiting if nobody reads any more (frees the thread)
            if self._stop.is_set():
                return False
            try:
                self._q.put(item, timeout=0.2)
                return True
            except queue.Full:
                continue
        self._pending = item  # keep the frame so reading can carry on if the consumer was only slow
        return False

    def _run(self) -> None:
        try:
            if self._pending is not None:
                item, self._pending = self._pending, None
                if not self._put(item) or not item[0]:
                    return
            while not self._stop.is_set():
                ok, frame = self._cap.read()
                if not self._put((ok, frame)) or not ok:
                    return
        except Exception:  # noqa: BLE001 - end the stream on any decode error
            self._put((False, None))

    def read(self):
        # A very dense frame can take longer than 60 s to count on a slow computer. The reader thread then
        # stops waiting, so start it again instead of waiting for it for ever.
        while True:
            try:
                return self._q.get(timeout=0.5)
            except queue.Empty:
                if self._t.is_alive() or self._stop.is_set():
                    continue
                if self._pending is not None:
                    self._t = threading.Thread(target=self._run, daemon=True)
                    self._t.start()
                else:
                    return (False, None)

    def close(self) -> None:
        self._stop.set()
        self._t.join(timeout=3)


class _Stopwatch:
    """Adds up how many seconds each part of an analysis takes (printed once at the end)."""

    def __init__(self) -> None:
        self.t: dict[str, float] = {}
        self.start = time.perf_counter()

    @contextmanager
    def lap(self, name: str):
        t0 = time.perf_counter()
        try:
            yield
        finally:
            self.t[name] = self.t.get(name, 0.0) + (time.perf_counter() - t0)

    def report(self, path_name: str, frames: int) -> None:
        total = time.perf_counter() - self.start
        parts = " | ".join(f"{k} {v:.1f}s" for k, v in self.t.items() if v >= 0.05)
        other = max(0.0, total - sum(self.t.values()))
        line = f"[CrowdPulse timing] {path_name}: total {total:.1f}s, {frames} frames | {parts} | other {other:.1f}s"
        logger.info(line)
        print(line, flush=True)


class _AsyncSink:
    """Writes the annotated video and evidence pictures in a background thread."""

    def __init__(self, writer: "cv2.VideoWriter | None", frames_dir: Path | None) -> None:
        self._writer = writer
        self._frames_dir = frames_dir
        self._q: queue.Queue = queue.Queue(maxsize=24)
        self._t = threading.Thread(target=self._run, daemon=True)
        self._t.start()

    def _run(self) -> None:
        # No idle time-out: person-ID matching can take minutes before the first frame arrives, and a
        # writer that had quit would leave put() waiting forever (the analysis then hung on "Processing").
        while True:
            item = self._q.get()
            if item is None:
                return
            frame, n = item
            try:
                if self._writer is not None:
                    self._writer.write(frame)
                if self._frames_dir is not None:
                    cv2.imwrite(str(self._frames_dir / f"{n:04d}.jpg"), frame)
            except Exception:  # noqa: BLE001
                logger.warning("annotated frame %s could not be written", n)

    def put(self, frame: np.ndarray, n: int) -> None:
        while True:
            if not self._t.is_alive():
                raise RuntimeError("annotated video writer stopped")
            try:
                self._q.put((frame, n), timeout=5)
                return
            except queue.Full:
                continue

    def close(self) -> None:
        if self._t.is_alive():
            self._q.put(None)
            self._t.join()


def _track_camera(frame: np.ndarray, k: int, state: dict, out: dict) -> None:
    """Add how far the camera has panned since the first frame (phase correlation on a small grey copy).

    A weak match (a cut to another scene, heavy motion blur) counts as no pan for that step."""
    h, w = frame.shape[:2]
    s = min(1.0, 320.0 / max(w, 1))
    gray = np.float32(cv2.cvtColor(cv2.resize(frame, None, fx=s, fy=s, interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY))
    prev = state.get("gray")
    if prev is not None and prev.shape == gray.shape:
        if state.get("win") is None or state["win"].shape != gray.shape:
            state["win"] = cv2.createHanningWindow(gray.shape[::-1], cv2.CV_32F)
        (dx, dy), response = cv2.phaseCorrelate(prev, gray, state["win"])
        if response >= 0.15 and abs(dx) < 0.25 * gray.shape[1] and abs(dy) < 0.25 * gray.shape[0]:
            state["x"] += dx / s
            state["y"] += dy / s
    state["gray"] = gray
    out[k] = (float(state["x"]), float(state["y"]))


@contextmanager
def _no_lap():
    yield


def _precompute_detections(path: Path, det: PersonDetector, stride: int, max_frames: int, sw: "_Stopwatch | None" = None) -> list[list]:
    """Detect on exactly the frames the main loop will sample (needed for whole-clip filtering)."""
    cap = cv2.VideoCapture(str(path))
    reader = _PrefetchCap(cap)
    out: list[list] = []
    idx = 0
    try:
        while len(out) < max_frames:
            with sw.lap("reading video") if sw else _no_lap():
                ok, frame = reader.read()
            if not ok:
                break
            if idx % stride != 0:
                idx += 1
                continue
            if frame is None or not isinstance(frame, np.ndarray):
                idx += 1
                continue
            with sw.lap("person detector") if sw else _no_lap():
                out.append(det.detect(_maybe_downscale(frame)))
            idx += 1
    finally:
        reader.close()
        cap.release()
    return out


def _simple_numbering(id_frames: list[list[Obs]]) -> dict[tuple[int, int], int]:
    """Fallback numbering: 1, 2, 3 in the order people first appear, one number per tracker track."""
    first: dict[int, tuple] = {}
    for fr in id_frames:
        for o in fr:
            key = (o.k, (o.bbox[0] + o.bbox[2]) / 2.0, o.bbox[1])
            if o.tid not in first or key < first[o.tid]:
                first[o.tid] = key
    new = {tid: n for n, (tid, _) in enumerate(sorted(first.items(), key=lambda kv: kv[1]), start=1)}
    return {(o.k, o.tid): new[o.tid] for fr in id_frames for o in fr}


def _render_with_ids(path: Path, stride: int, draw_log: list, mapping: dict, sink: "_AsyncSink | None"):
    """Second look at the clip: draw every box with its final ID. Returns the best preview picture."""
    first_k: dict[int, int] = {}
    for (k, _tid), pid in mapping.items():
        if pid not in first_k or k < first_k[pid]:
            first_k[pid] = k
    cap2 = cv2.VideoCapture(str(path))
    rd = _PrefetchCap(cap2)
    best: tuple[int, np.ndarray] | None = None
    idx = 0
    j = 0
    try:
        while j < len(draw_log):
            ok, fr = rd.read()
            if not ok:
                break
            if idx % stride != 0:
                idx += 1
                continue
            if fr is None or not isinstance(fr, np.ndarray):
                idx += 1
                continue
            frame = _maybe_downscale(fr)
            k, _idx, boxes = draw_log[j]
            count = len(boxes)
            shown = [
                Track(track_id=mapping[(k, tid)], bbox=bb, confidence=cf,
                      centroid=((bb[0] + bb[2]) / 2.0, (bb[1] + bb[3]) / 2.0))
                for tid, bb, cf in boxes
            ]
            unique_so_far = sum(1 for v in first_k.values() if v <= k)
            annotated = _draw_detections(frame, shown, frame_count=count, unique_so_far=unique_so_far)
            if sink is not None:
                sink.put(annotated, k)
            if shown and (best is None or count >= best[0]):
                best = (count, annotated.copy())
            j += 1
            idx += 1
    finally:
        rd.close()
        cap2.release()
    if j < len(draw_log):
        logger.warning("ID drawing pass stopped early (%s of %s frames)", j, len(draw_log))
    return best


def process_video_file(
    path: str | Path,
    *,
    frame_stride: int = 10,
    max_frames: int = 120,
    detector: PersonDetector | None = None,
    zones: list[ZoneDef] | None = None,
    venue_zones: list[dict] | None = None,
    annotated_out: str | Path | None = None,
    preview_out: str | Path | None = None,
    static_filter: bool | None = None,
    count_mode: str | None = None,
    visible_area_m2: float | None = None,
) -> VideoDetectionResult:
    path = Path(path)
    if not path.exists():
        raise FileNotFoundError(f"Video not found: {path}")
    if path.stat().st_size <= 0:
        raise ValueError(f"Video file is empty: {path.name}")

    sw = _Stopwatch()
    with sw.lap("opening video"):
        path = ensure_opencv_readable(path)
    det = detector or get_person_detector()
    tracker = CentroidTracker()
    cap = cv2.VideoCapture(str(path))
    if not cap.isOpened():
        raise ValueError(f"Cannot open video (unsupported or corrupt): {path.name}")

    fps = float(cap.get(cv2.CAP_PROP_FPS) or 25.0)
    if fps <= 0 or fps > 240:
        fps = 25.0
    total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    src_w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 640)
    src_h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 360)
    if src_w <= 0 or src_h <= 0:
        cap.release()
        raise ValueError(f"Video has invalid dimensions: {path.name}")
    # Sample across the *entire* clip so a 10-minute CCTV file is not reduced to the first few seconds.
    if total > max_frames:
        stride = max(1, int(math.ceil(total / float(max_frames))))
    else:
        stride = 1 if total > 0 else max(1, frame_stride)
    width, height = src_w, src_h
    if max(src_w, src_h) > MAX_DETECT_SIDE:
        scale = MAX_DETECT_SIDE / float(max(src_w, src_h))
        width = max(2, int(src_w * scale) - int(src_w * scale) % 2)
        height = max(2, int(src_h * scale) - int(src_h * scale) % 2)
    logger.info(
        "pipeline.detect start path=%s total_frames=%s fps=%.1f stride=%s max_frames=%s size=%sx%s",
        path.name,
        total,
        fps,
        stride,
        max_frames,
        width,
        height,
    )

    zone_defs = zones or zones_from_venue_dict(venue_zones or [])
    assigner = ZoneAssigner(zone_defs, width, height) if zone_defs else None
    clip_detail = ClipDetail()
    with sw.lap("choosing counting method"):
        use_density, dcounter = _choose_count_mode(cap, total, count_mode or settings.count_mode, width, height, clip_detail)
    # dense-mode state
    flow_gap = 1 if stride <= 1 else max(1, min(stride - 1, int(round(fps * 0.25))))
    pending_flow: dict | None = None
    label_cache: dict[tuple[int, int], np.ndarray] = {}
    dz_speed: dict[str, list[float]] = {z.code: [] for z in zone_defs}
    dz_opp: dict[str, list[float]] = {z.code: [] for z in zone_defs}

    timeline: list[TimelinePoint] = []
    sample_boxes: list[dict] = []
    samples: list[TrackSample] = []
    idx = 0
    processed = 0
    counts: list[int] = []
    dark_flags: list[bool] = []  # density mode only: frame too dark to count
    zone_series: dict[str, list[int]] = {z.code: [] for z in zone_defs}
    seen_tracks: set[int] = set()
    prev_centroids: dict[int, tuple[float, float, float]] = {}  # tid -> x,y,t
    # Camera pan per processed frame (pixels of the analysed frame), so a panning camera is not read as
    # everybody walking. Positions used for speed and direction are taken relative to the background.
    cam_shift: dict[int, tuple[float, float]] = {}
    cam_prev: dict[str, object] = {"gray": None, "x": 0.0, "y": 0.0}

    writer: cv2.VideoWriter | None = None
    annotated_path: str | None = None
    preview_path: str | None = None
    best_preview: tuple[int, np.ndarray] | None = None  # (count, frame)
    write_fps = max(2.0, min(fps / stride, 12.0))
    frames_dir: Path | None = None
    if annotated_out:
        out_p = Path(annotated_out)
        out_p.parent.mkdir(parents=True, exist_ok=True)
        # Raw OpenCV writer (mp4v) — will be transcoded to H.264 for browsers
        raw_p = out_p.with_name(out_p.stem + "_raw.mp4")
        fourcc = cv2.VideoWriter_fourcc(*"mp4v")
        writer = cv2.VideoWriter(str(raw_p), fourcc, write_fps, (width, height))
        if writer.isOpened():
            annotated_path = str(raw_p.resolve())
        else:
            logger.warning("Annotated VideoWriter failed to open path=%s", raw_p)
            writer = None
        frames_dir = out_p.parent / f"{out_p.stem}_frames"
        if frames_dir.exists():
            for old in frames_dir.glob("*.jpg"):
                old.unlink(missing_ok=True)
        frames_dir.mkdir(parents=True, exist_ok=True)

    use_static_filter = settings.static_filter_enabled if static_filter is None else static_filter
    pre_dets: list[list] | None = None
    if use_static_filter and not use_density:
        pre_dets = _precompute_detections(path, det, stride, max_frames, sw)
        with sw.lap("fixed-object filter"):
            pre_dets, n_static = suppress_static_detections(
                pre_dets, max_mean_conf=settings.static_filter_max_conf
            )
        if n_static:
            logger.info("pipeline.detect static_filter removed %d fixed-object detections", n_static)

    sink = _AsyncSink(writer, frames_dir) if (writer is not None or frames_dir is not None) else None
    reader = _PrefetchCap(cap)
    id_mode = (not use_density) and settings.id_resolver_enabled
    embedder: AppearanceEmbedder | None = None
    if id_mode:
        try:
            embedder = AppearanceEmbedder()
        except Exception as exc:  # noqa: BLE001
            logger.warning("appearance fingerprints unavailable (%s); IDs use position only", exc)
    id_frames: list[list[Obs]] = []  # what was seen in each processed frame, for the final numbering
    draw_log: list[tuple[int, int, list]] = []  # (processed frame, video frame, boxes), used once the IDs are final
    sample_box_k = 0

    def record_frame(k: int, idx: int, active: list[Track]) -> None:
        """Add one processed frame's people to the counts, zones, speeds and timeline."""
        nonlocal sample_boxes, sample_box_k
        t_sec = idx / fps if fps > 0 else float(idx)
        frame_speeds: list[float] = []
        frame_headings: list[float] = []

        zone_counts: dict[str, int] = {z.code: 0 for z in zone_defs}
        cx, cy = cam_shift.get(k, (0.0, 0.0))
        for t in active:
            foot = ((t.bbox[0] + t.bbox[2]) / 2.0, t.bbox[3])
            ground = (foot[0] - cx, foot[1] - cy)  # where the feet are relative to the background
            z = assigner.assign(foot) if assigner else None
            zc = z.code if z else None
            if zc:
                zone_counts[zc] = zone_counts.get(zc, 0) + 1
            samples.append(
                TrackSample(
                    track_id=t.track_id,
                    zone_code=zc,
                    x=ground[0],
                    y=ground[1],
                    time_sec=t_sec,
                    confidence=t.confidence,
                )
            )
            prev = prev_centroids.get(t.track_id)
            if prev:
                dt = max(t_sec - prev[2], 1e-3)
                dist = float(np.hypot(ground[0] - prev[0], ground[1] - prev[1]))
                ppm = max(float(t.bbox[3] - t.bbox[1]) / 1.7, 1.0)  # a person is about 1.7 m tall
                speed = min((dist / ppm) / dt, 3.5)
                frame_speeds.append(speed)
                if speed >= 0.3:  # standing people only jitter
                    frame_headings.append(float(np.arctan2(ground[1] - prev[1], ground[0] - prev[0])))
            prev_centroids[t.track_id] = (ground[0], ground[1], t_sec)

        for code in zone_series:
            zone_series[code].append(int(zone_counts.get(code, 0)))

        count = len(active)
        confs = [t.confidence for t in active]
        avg_conf = float(np.mean(confs)) if confs else 0.0
        mean_speed = float(np.mean(frame_speeds)) if frame_speeds else 0.0
        opposing = 0.0
        if len(frame_headings) >= 2:
            arr = np.asarray(frame_headings)
            R = float(np.hypot(np.mean(np.cos(arr)), np.mean(np.sin(arr))))
            opposing = float(np.clip(1.0 - R, 0.0, 1.0))

        timeline.append(
            TimelinePoint(
                frame_index=idx,
                time_sec=round(t_sec, 3),
                count=count,
                avg_confidence=round(avg_conf, 3),
                zone_counts=zone_counts,
                active_tracks=count,
                mean_speed=round(mean_speed, 3),
                opposing_flow=round(opposing, 3),
            )
        )
        counts.append(count)
        if not sample_boxes and active:
            sample_box_k = k
            sample_boxes = [
                {
                    "track_id": t.track_id,
                    "bbox": t.bbox,
                    "confidence": round(t.confidence, 3),
                }
                for t in active[:12]
            ]

    while processed < max_frames:
        with sw.lap("reading video"):
            ok, frame = reader.read()
        if not ok:
            break
        if use_density and pending_flow is not None and idx == pending_flow["idx"] + flow_gap:
            nb = _maybe_downscale(frame) if frame is not None else None
            if nb is not None:
                fw = pending_flow["gray"].shape[1]
                gray_b = cv2.cvtColor(cv2.resize(nb, (fw, pending_flow["gray"].shape[0])), cv2.COLOR_BGR2GRAY)
                dt_flow = flow_gap / fps
                sp, opp, per_zone = _flow_stats(
                    pending_flow["gray"], gray_b, pending_flow["den"], pending_flow["label"],
                    len(zone_defs), dt_flow, scale_to_work=width / float(fw),
                )
                tp = timeline[pending_flow["k"]]
                tp.mean_speed, tp.opposing_flow = round(sp, 3), round(opp, 3)
                for zi, z in enumerate(zone_defs):
                    if per_zone[zi][2] > 1e-9:
                        dz_speed[z.code].append(per_zone[zi][0])
                        dz_opp[z.code].append(per_zone[zi][1])
            pending_flow = None

        if idx % stride != 0:
            idx += 1
            continue

        if frame is None or not isinstance(frame, np.ndarray):
            idx += 1
            continue

        full_frame = frame  # head counting needs every pixel; everything else uses the smaller copy
        frame = _maybe_downscale(frame)

        if use_density:
            with sw.lap("density model"):
                d_total, d_map = dcounter.estimate(full_frame, clip_detail)
            fh, fw_ = frame.shape[:2]
            label_full = None
            zone_counts_f: dict[str, float] = {}
            if zone_defs:
                key = (fh, fw_)
                if key not in label_cache:
                    label_cache[key] = _zone_label_map(assigner, fw_, fh)
                full_den = resize_density(d_map, fw_, fh)
                lab = label_cache[key]
                zone_counts_f = {z.code: float(full_den[lab == i].sum()) for i, z in enumerate(zone_defs)}
            t_sec = idx / fps if fps > 0 else float(idx)
            count = int(round(d_total))
            dark_flags.append(_too_dark(full_frame))
            zc_int = {c: int(round(v)) for c, v in zone_counts_f.items()}
            for code in zone_series:
                zone_series[code].append(int(zc_int.get(code, 0)))
            timeline.append(
                TimelinePoint(
                    frame_index=idx, time_sec=round(t_sec, 3), count=count, avg_confidence=0.0,
                    zone_counts=zc_int or {z.code: 0 for z in zone_defs}, active_tracks=0,
                    mean_speed=0.0, opposing_flow=0.0, low_light=dark_flags[-1],
                )
            )
            counts.append(count)
            # set up optical flow for this sample (completed when the neighbour frame arrives)
            fw_small = 480
            fh_small = max(2, int(round(fh * fw_small / fw_)))
            small = cv2.resize(frame, (fw_small, fh_small))
            if zone_defs:
                lab_small = cv2.resize(label_cache[(fh, fw_)].astype(np.uint8), (fw_small, fh_small),
                                       interpolation=cv2.INTER_NEAREST).astype(np.int16)
            else:
                lab_small = np.zeros((fh_small, fw_small), dtype=np.int16)
            pending_flow = {
                "idx": idx, "k": len(timeline) - 1,
                "gray": cv2.cvtColor(small, cv2.COLOR_BGR2GRAY),
                "den": cv2.resize(d_map, (fw_small, fh_small), interpolation=cv2.INTER_LINEAR),
                "label": lab_small,
            }
            annotated = _draw_density(frame, d_map, d_total, zone_counts_f, assigner)
            if sink is not None:
                sink.put(annotated, processed)
            if best_preview is None or count >= best_preview[0]:
                best_preview = (count, annotated.copy())
            processed += 1
            idx += 1
            continue

        with sw.lap("camera motion"):
            _track_camera(frame, processed, cam_prev, cam_shift)

        if pre_dets is not None and processed < len(pre_dets):
            detections = pre_dets[processed]
        else:
            with sw.lap("person detector"):
                detections = det.detect(frame)
        active = tracker.update(detections)
        for t in active:
            seen_tracks.add(t.track_id)
        if id_mode:
            with sw.lap("person IDs"):
                embs = None
                if embedder is not None and active:
                    try:
                        embs = embedder.embed(frame, [t.bbox for t in active])
                    except Exception as exc:  # noqa: BLE001
                        logger.warning("fingerprint step failed (%s)", exc)
                        embedder = None
                id_frames.append([
                    Obs(processed, t.track_id, tuple(float(v) for v in t.bbox),
                        (embs[i] if (embs is not None and float(np.abs(embs[i]).sum()) > 0) else None),
                        float(t.confidence))
                    for i, t in enumerate(active)
                ])
                draw_log.append((processed, idx, [(t.track_id, [float(v) for v in t.bbox], float(t.confidence)) for t in active]))

        if not id_mode:
            record_frame(processed, idx, active)
            count = len(active)
            annotated = _draw_detections(
                frame,
                active,
                frame_count=count,
                unique_so_far=len(seen_tracks),
            )
            if sink is not None:
                sink.put(annotated, processed)
            if active and (best_preview is None or count >= best_preview[0]):
                best_preview = (count, annotated.copy())

        processed += 1
        idx += 1

    reader.close()
    cap.release()
    n_final_ids = len(seen_tracks)
    tracker_name = "centroid-iou"
    if id_mode:
        with sw.lap("person IDs"):
            try:
                id_map, id_info = resolve_identities(
                    id_frames,
                    fps_eff=fps / float(max(1, stride)),
                    frame_w=width,
                    frame_h=height,
                    max_gap_sec=settings.reid_max_gap_sec,
                    use_appearance=embedder is not None,
                    camera_shift=cam_shift,
                )
                logger.info("person IDs: %s (fingerprint=%s)", id_info, embedder.method if embedder else "none")
                if embedder is not None and not id_info.get("appearance_weak", True):
                    tracker_name = embedder.method  # "reid-yolo26n", "reid-onnx" or "colour"
            except Exception as exc:  # noqa: BLE001
                logger.warning("ID clean-up failed (%s); numbering by first appearance", exc)
                id_map = _simple_numbering(id_frames)
            n_final_ids = len(set(id_map.values()))
            # boxes whose ID was dropped (not a person) are left out of the drawing and of every count
            draw_log = [(k, fi, [b for b in boxes if (k, b[0]) in id_map]) for k, fi, boxes in draw_log]
            for k, fi, boxes in draw_log:
                record_frame(k, fi, [
                    Track(track_id=tid, bbox=bb, confidence=cf,
                          centroid=((bb[0] + bb[2]) / 2.0, (bb[1] + bb[3]) / 2.0))
                    for tid, bb, cf in boxes
                ])
            for b in sample_boxes:
                b["track_id"] = id_map.get((sample_box_k, b["track_id"]), b["track_id"])
        with sw.lap("drawing IDs"):
            best_preview = _render_with_ids(path, stride, draw_log, id_map, sink)
    with sw.lap("saving video"):
        if sink is not None:
            sink.close()
        if writer is not None:
            writer.release()

    # Convert raw mp4v → H.264 browser-playable file at annotated_out path
    if annotated_path and annotated_out:
        raw = Path(annotated_path)
        final = Path(annotated_out)
        with sw.lap("converting video"):
            converted = transcode_browser_mp4(raw, fps=write_fps)
        if converted and converted.exists():
            if converted.resolve() != final.resolve():
                if final.exists():
                    final.unlink(missing_ok=True)
                converted.replace(final)
            annotated_path = str(final.resolve())
        elif raw.exists():
            # Fallback: keep raw (may not play in Chrome)
            if final.exists():
                final.unlink(missing_ok=True)
            raw.replace(final)
            annotated_path = str(final.resolve())

    if best_preview is not None and preview_out:
        prev_p = Path(preview_out)
        prev_p.parent.mkdir(parents=True, exist_ok=True)
        if cv2.imwrite(str(prev_p), best_preview[1]):
            preview_path = str(prev_p.resolve())
    elif annotated_path and preview_out is None:
        pass

    duration = (total / fps) if fps > 0 and total > 0 else (timeline[-1].time_sec if timeline else 0.0)
    sw.report(path.name, processed)

    if processed == 0:
        logger.warning("pipeline.detect empty_frames path=%s — no readable frames", path.name)
    else:
        logger.info(
            "pipeline.detect done path=%s frames=%s max_count=%s tracks=%s",
            path.name,
            processed,
            max(counts) if counts else 0,
            n_final_ids,
        )

    # frames too dark to count are left out of the averages (per-frame counts and the peak stay as they are);
    # if every frame is dark there is nothing better to average, so all are kept
    n_dark = int(sum(dark_flags)) if use_density else 0
    keep = [not d for d in dark_flags] if (use_density and 0 < n_dark < len(dark_flags)) else None

    def _kept(series: list) -> list:
        return [v for v, k in zip(series, keep) if k] if keep is not None and len(series) == len(keep) else list(series)

    if use_density:
        # density mode: the last sampled frame can be a camera pan to the stage, so report the clip
        # average (this is also what the risk score uses) to keep cards and scores consistent
        latest_counts = {
            z.code: (int(round(float(np.mean(_kept(zone_series[z.code]))))) if zone_series[z.code] else 0)
            for z in zone_defs
        }
    else:
        latest_counts = {z.code: (zone_series[z.code][-1] if zone_series[z.code] else 0) for z in zone_defs}
    if use_density and visible_area_m2 and visible_area_m2 > 0 and assigner is not None and zone_defs:
        # Operator-supplied ground area actually visible to the camera. The venue seed areas describe
        # whole zones, but a close-up camera only sees a slice of them, which makes density far too
        # low. Split the visible area across zones by each zone's share of the frame.
        lab = _zone_label_map(assigner, 160, 90)
        shares = np.bincount(lab.ravel().astype(np.int64), minlength=len(zone_defs)).astype(float)
        shares = shares[: len(zone_defs)]
        shares = shares / max(shares.sum(), 1.0)
        zone_defs = [
            dataclasses.replace(z, area_m2=max(float(visible_area_m2) * float(shares[i]), 1.0))
            for i, z in enumerate(zone_defs)
        ]
    zone_areas = {z.code: z.area_m2 for z in zone_defs}
    if use_density:
        zone_analytics = {}
        for code, area in zone_areas.items():
            cnt = int(latest_counts.get(code, 0))
            dens = cnt / max(area, 1e-6)
            sp_l, op_l = dz_speed.get(code, []), dz_opp.get(code, [])
            msp = float(np.mean(sp_l)) if sp_l else 0.0
            opp = float(np.mean(op_l)) if op_l else 0.0
            zone_analytics[code] = {
                "count": cnt,
                "density": round(dens, 4),
                "mean_speed": round(msp, 3),
                "opposing_flow": round(opp, 3),
                "congestion_index": round(float(np.clip((dens / 4.0) * (1.0 - min(msp / 1.2, 1.0)), 0.0, 1.0)), 3),
                "abnormal_motion": round(float(np.clip(2.0 * np.mean(np.asarray(sp_l) >= 2.5), 0.0, 1.0)) if len(sp_l) >= 4 else 0.0, 3),
                "group_cohesion": 0.0,
                "exit_pressure": round(float(np.clip(dens / 3.0 + opp * 0.5, 0.0, 2.0)), 3),
                "avg_confidence": 0.0,
                "speed_samples": len(sp_l),
            }
    else:
        zone_analytics = compute_zone_analytics(
            samples,
            zone_areas=zone_areas,
            latest_counts=latest_counts,
        )

    zone_summary: dict[str, dict] = {}
    busiest = int(np.argmax(counts)) if counts else 0  # the one moment with the most people
    for z in zone_defs:
        series = zone_series.get(z.code, [])
        latest = latest_counts.get(z.code, 0)
        analytics = zone_analytics.get(z.code, {})
        zone_summary[z.code] = {
            "zone_id": z.id,
            "name": z.name,
            "area_m2": z.area_m2,
            "latest_count": latest,
            "count_at_busiest": series[busiest] if busiest < len(series) else 0,
            "max_count": max(series) if series else 0,
            "avg_count": round(float(np.mean(_kept(series))), 3) if series else 0.0,
            "density": analytics.get("density", round(latest / max(z.area_m2, 1e-6), 4)),
            "mean_speed": analytics.get("mean_speed", 0.0),
            "opposing_flow": analytics.get("opposing_flow", 0.0),
            "congestion_index": analytics.get("congestion_index", 0.0),
            "abnormal_motion": analytics.get("abnormal_motion", 0.0),
            "group_cohesion": analytics.get("group_cohesion", 0.0),
            "exit_pressure": analytics.get("exit_pressure", 0.0),
        }

    return VideoDetectionResult(
        engine=dcounter.label if use_density else det.info.name,
        backend="density-map" if use_density else det.info.backend,
        tracker="optical-flow" if use_density else tracker_name,
        fps=round(fps, 3),
        frame_count=total,
        frames_processed=processed,
        frame_stride=stride,
        duration_sec=round(float(duration), 3),
        max_count=max(counts) if counts else 0,
        avg_count=round(float(np.mean(_kept(counts))), 3) if counts else 0.0,
        timeline=timeline,
        sample_boxes=sample_boxes,
        zone_summary=zone_summary,
        unique_tracks=(max(counts) if counts else 0) if use_density else n_final_ids,
        zone_analytics=zone_analytics,
        annotated_path=annotated_path,
        preview_path=preview_path,
        dark_frames=n_dark,
    )


def result_to_dict(result: VideoDetectionResult) -> dict:
    return {
        "engine": result.engine,
        "backend": result.backend,
        "tracker": result.tracker,
        "fps": result.fps,
        "frame_count": result.frame_count,
        "frames_processed": result.frames_processed,
        "frame_stride": result.frame_stride,
        "duration_sec": result.duration_sec,
        "max_count": result.max_count,
        "avg_count": result.avg_count,
        "unique_tracks": result.unique_tracks,
        "dark_frames": result.dark_frames,
        "zone_summary": result.zone_summary,
        "zone_analytics": result.zone_analytics,
        "timeline": [asdict(p) for p in result.timeline],
        "sample_boxes": result.sample_boxes,
        "annotated_path": result.annotated_path,
        "preview_path": result.preview_path,
    }
