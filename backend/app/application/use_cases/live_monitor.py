"""Live CCTV monitoring: read one camera stream, count, score the zone and raise alerts."""

from __future__ import annotations

import asyncio
import json
import logging
import os
import struct
import subprocess
import sys
import threading
import time
from pathlib import Path
from urllib.parse import quote, urlsplit, urlunsplit
from uuid import UUID, uuid4

# CCTV streams are far more stable over TCP; must be set before a stream is opened.
os.environ.setdefault("OPENCV_FFMPEG_CAPTURE_OPTIONS", "rtsp_transport;tcp")

import cv2
import numpy as np

from app.application.use_cases.evaluate_risk import EvaluateVenueRiskUseCase
from app.application.use_cases.process_video import ProcessVideoUseCase
from app.core.config import settings
from app.ai.perception.video_processor import process_video_file, result_to_dict
from app.infrastructure.persistence.database import SessionLocal
from app.infrastructure.persistence.models import AlertModel, RiskSnapshotModel
from app.ai.analytics.session import live_feed
from app.infrastructure.persistence.twin_store import twin_store

logger = logging.getLogger(__name__)

WEBCAM = "webcam"
SCHEMES = ("rtsp", "rtsps", "http", "https")
OPEN_TIMEOUT_MS = 8000
READ_TIMEOUT_MS = 8000
RETRY_SECONDS = 3
STALE_SECONDS = 10  # no new frame for this long means the camera is not live
SNAPSHOT_EVERY = 60  # seconds between history records
CLIP_SECONDS = 6  # length of each analysed piece
CLIP_FPS = 10
CLIP_SAMPLES = 6  # pictures analysed from each piece, so results keep up with the camera
WARMUP_SECONDS = 4  # the first pictures after connecting are often broken
BLANK_SPREAD = 8.0  # grey-level spread below which a picture holds nothing


class CameraStore:
    """Saved cameras. Kept in a private file on the server; passwords never leave it."""

    def __init__(self, path: Path | None = None):
        self.path = path or Path(settings.video_upload_dir).parent / "live_cameras.json"

    def all(self) -> list[dict]:
        try:
            return json.loads(self.path.read_text())
        except (FileNotFoundError, ValueError):
            return []

    def get(self, camera_id: str) -> dict | None:
        return next((c for c in self.all() if c["id"] == camera_id), None)

    def _write(self, cameras: list[dict]) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        fd = os.open(self.path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w") as f:
            json.dump(cameras, f, indent=2)

    def save(self, camera: dict) -> dict:
        cameras = [c for c in self.all() if c["name"].lower() != camera["name"].lower()]
        camera = {**camera, "id": str(uuid4())}
        self._write(cameras + [camera])
        return camera

    def delete(self, camera_id: str) -> None:
        self._write([c for c in self.all() if c["id"] != camera_id])


def public(camera: dict) -> dict:
    return {k: camera.get(k) for k in ("id", "name", "address", "username", "area_m2")}


def clean_address(address: str) -> str:
    """Accept a webcam or a network stream, never a local file path."""
    address = (address or "").strip()
    if address.lower() == WEBCAM:
        return WEBCAM
    parts = urlsplit(address)
    if parts.scheme.lower() not in SCHEMES or not parts.hostname:
        raise ValueError("Enter a stream address that starts with rtsp://, rtsps://, http:// or https://")
    if parts.username or parts.password:
        raise ValueError("Put the username and password in their own boxes, not inside the address")
    return address


def stream_source(camera: dict) -> str | int:
    address = clean_address(camera["address"])
    if address == WEBCAM:
        return 0
    user, password = camera.get("username") or "", camera.get("password") or ""
    if not user:
        return address
    parts = urlsplit(address)
    login = quote(user, safe="") + (":" + quote(password, safe="") if password else "")
    return urlunsplit(parts._replace(netloc=f"{login}@{parts.netloc}"))


WEBCAM_HELP = (
    "No picture from the webcam. On a Mac: System Settings → Privacy & Security → Camera, "
    "switch on the app you started the backend from (Terminal, iTerm or VS Code), "
    "quit it completely, start the backend again and press Start once more. "
    "Also close any app that is using the camera (Zoom, FaceTime, Photo Booth)."
)


WEBCAM_WORKER = [sys.executable, str(Path(__file__).with_name("webcam_worker.py"))]


def read_picture(proc: subprocess.Popen) -> np.ndarray | None:
    """Read one picture sent by the webcam program."""
    head = proc.stdout.read(4)
    if len(head) < 4:
        return None
    size = struct.unpack(">I", head)[0]
    data = proc.stdout.read(size)
    if len(data) < size:
        return None
    return cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)


def open_capture(source: str | int) -> cv2.VideoCapture:
    return cv2.VideoCapture(
        source,
        cv2.CAP_FFMPEG,
        [cv2.CAP_PROP_OPEN_TIMEOUT_MSEC, OPEN_TIMEOUT_MS, cv2.CAP_PROP_READ_TIMEOUT_MSEC, READ_TIMEOUT_MS],
    )


def test_webcam() -> tuple[bool, str]:
    proc = subprocess.Popen(WEBCAM_WORKER, stdout=subprocess.PIPE)
    timer = threading.Timer(60, proc.kill)  # time to answer the Mac's permission question
    timer.start()
    try:
        frame = read_picture(proc)
    finally:
        timer.cancel()
        proc.kill()
        proc.wait()
    if frame is None:
        return False, WEBCAM_HELP
    return True, f"Connected. Picture received from the webcam ({frame.shape[1]}x{frame.shape[0]})."


def test_connection(camera: dict) -> tuple[bool, str]:
    if stream_source(camera) == 0:
        return test_webcam()
    cap = open_capture(stream_source(camera))
    try:
        ok, frame = cap.read() if cap.isOpened() else (False, None)
    finally:
        cap.release()
    if ok and frame is not None:
        return True, f"Connected. Picture received from the camera ({frame.shape[1]}x{frame.shape[0]})."
    if camera["address"] == WEBCAM:
        return False, WEBCAM_HELP
    return False, "No picture received. Check the address, username, password and that this computer can reach the camera."


class FrameReader(threading.Thread):
    """Reads the stream all the time so the analysis always gets the newest frame, not a backlog."""

    def __init__(self, source: str | int):
        super().__init__(daemon=True)
        self.source = source
        self.proc: subprocess.Popen | None = None
        self.stopped = threading.Event()
        self.frame: np.ndarray | None = None
        self.frame_at = 0.0
        self.number = 0
        self.first_at = 0.0

    def close(self) -> None:
        self.stopped.set()
        if self.proc:
            self.proc.kill()

    def _store(self, frame: np.ndarray) -> None:
        self.frame, self.frame_at = frame, time.time()
        self.first_at = self.first_at or self.frame_at
        self.number += 1

    def _run_webcam(self) -> None:
        self.proc = subprocess.Popen(WEBCAM_WORKER, stdout=subprocess.PIPE)
        try:
            while not self.stopped.is_set():
                frame = read_picture(self.proc)
                if frame is None:
                    break
                self._store(frame)
        finally:
            self.proc.kill()
            self.proc.wait()

    def run(self) -> None:
        while not self.stopped.is_set():
            if isinstance(self.source, int):
                self._run_webcam()
                self.stopped.wait(RETRY_SECONDS)
                continue
            cap = open_capture(self.source)
            while cap.isOpened() and not self.stopped.is_set():
                ok, frame = cap.read()
                if not ok or frame is None:
                    break
                self._store(frame)
            cap.release()
            self.stopped.wait(RETRY_SECONDS)


def record_clip(reader: "FrameReader", path: Path) -> bool:
    """Write the next few seconds of the stream to a video file."""
    writer, seen, end = None, 0, time.time() + CLIP_SECONDS
    while time.time() < end and not reader.stopped.is_set():
        if reader.number != seen:
            seen, frame = reader.number, reader.frame
            if float(frame.std()) >= BLANK_SPREAD:
                if writer is None:
                    size = (frame.shape[1], frame.shape[0])
                    writer = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"mp4v"), CLIP_FPS, size)
                writer.write(cv2.resize(frame, size))
        time.sleep(1.0 / CLIP_FPS)
    if writer is None:
        return False
    writer.release()
    return True


def drop_settled_alerts() -> None:
    """Remove untouched alerts for zones whose score is no longer high."""
    def keep(alert: dict) -> bool:
        card = twin_store.latest_risks.get(alert["zone_id"])
        score = card and card["risk"]["dcrs"]
        acted = any((a.get("status") or "pending") != "pending" for a in alert.get("actions") or [])
        return acted or (score is not None and score >= settings.risk_orange_threshold)

    twin_store.alerts = [a for a in twin_store.alerts if keep(a)]


def window_result(result, risk: dict, number: int, started: float) -> dict:
    """Same shape as the result of an uploaded video."""
    by_zone = {
        c["zone"]["code"]: {"dcrs": c["risk"]["dcrs"], "band": c["risk"]["band"]}
        for c in risk.get("zones", [])
        if c["risk"]["dcrs"] is not None
    }
    data = result_to_dict(result)
    return {
        "number": number,
        "backend": result.backend,
        "summary": {"max_count": result.max_count, "avg_count": result.avg_count},
        "zone_summary": result.zone_summary,
        "risk_by_zone": by_zone,
        "peak_zone": risk.get("peak_zone"),
        "peak_band": risk.get("peak_band"),
        "peak_dcrs": risk.get("peak_dcrs"),
        "timeline": data["timeline"],
        "annotated_url": f"/api/v1/live/window/{number}/annotated" if result.annotated_path else None,
        "preview_url": f"/api/v1/live/window/{number}/preview" if result.preview_path else None,
        "analysed_at": time.time(),
        "seconds_per_update": round(time.time() - started, 1),
    }


async def load_zones() -> list[dict]:
    async with SessionLocal() as session:
        return await ProcessVideoUseCase(session)._load_zones(None)


async def analyse_window(clip: Path, folder: Path, number: int, previous: int, area_m2: float | None, frames: int, stride: int):
    """Analyse one short clip exactly like an uploaded video. Returns the risk and the result."""
    started = time.time()
    result = await asyncio.to_thread(
        process_video_file,
        str(clip),
        frame_stride=stride,
        max_frames=frames,
        venue_zones=await load_zones(),
        annotated_out=folder / f"{number}_annotated.mp4",
        preview_out=folder / f"{number}_preview.jpg",
        visible_area_m2=area_m2 or None,
    )
    ProcessVideoUseCase(None)._push_zone_counts_to_twin(result.zone_summary, density_mode=result.backend == "density-map")
    risk = EvaluateVenueRiskUseCase().execute()
    drop_settled_alerts()
    for old in folder.glob("*_*.*"):  # keep only the two newest windows
        if int(old.name.split("_")[0]) not in (number, previous):
            old.unlink(missing_ok=True)
    return risk, window_result(result, risk, number, started)


async def record_history(risk: dict, alerts: list[dict]) -> None:
    """Keep history for analytics and reports."""
    try:
        async with SessionLocal() as session:
            for card in risk.get("zones", []):
                if card["risk"]["dcrs"] is None:
                    continue
                session.add(
                    RiskSnapshotModel(
                        zone_id=UUID(card["zone"]["id"]),
                        dcrs=float(card["risk"]["dcrs"]),
                        band=str(card["risk"]["band"]),
                        metrics=card.get("metrics") or {},
                        features=card.get("features") or {},
                        explanation=card.get("explanation") or {},
                        source="live",
                    )
                )
            for alert in alerts:
                await session.merge(
                    AlertModel(
                        id=UUID(alert["id"]),
                        zone_id=UUID(alert["zone_id"]),
                        severity=alert["severity"],
                        status="open",
                        dcrs=float(alert["dcrs"]),
                        band=str(alert["band"]),
                        explanation={
                            **(alert.get("explanation") or {}),
                            "actions": alert.get("actions"),
                            "rationale": alert.get("rationale"),
                        },
                    )
                )
            await session.commit()
    except Exception:  # noqa: BLE001
        logger.exception("live: could not save history")


class BrowserWebcam:
    """Pictures sent by the operator's browser from the webcam of the computer they are using."""

    MAX_PICTURES = 12
    MAX_BYTES = 6_000_000
    SIDE = 1280

    def __init__(self):
        self.busy = False
        self.number = int(time.time())
        self.saved_alerts: set[str] = set()
        self.last_saved = 0.0

    async def analyse(self, pictures: list[bytes], area_m2: float | None) -> dict:
        if self.busy:
            raise BusyError()
        self.busy = True
        try:
            frames = []
            for data in pictures[: self.MAX_PICTURES]:
                if len(data) > self.MAX_BYTES:
                    raise ValueError("A picture is too large")
                frame = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)
                if frame is None:
                    raise ValueError("A picture could not be read")
                if float(frame.std()) >= BLANK_SPREAD:
                    scale = min(1.0, self.SIDE / max(frame.shape[:2]))
                    frames.append(cv2.resize(frame, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA) if scale < 1 else frame)
            if not frames:
                raise ValueError("The camera picture is blank. Check the camera.")
            folder = Path(settings.video_upload_dir) / "live"
            folder.mkdir(parents=True, exist_ok=True)
            clip = folder / "browserclip.mp4"
            height, width = frames[0].shape[:2]
            writer = cv2.VideoWriter(str(clip), cv2.VideoWriter_fourcc(*"mp4v"), 2, (width, height))
            for frame in frames:
                writer.write(cv2.resize(frame, (width, height)))
            writer.release()
            previous, self.number = self.number, self.number + 1
            risk, result = await analyse_window(clip, folder, self.number, previous, area_m2, len(frames), 1)
            new = [a for a in twin_store.alerts if a["id"] not in self.saved_alerts]
            if new or time.time() - self.last_saved >= SNAPSHOT_EVERY:
                await record_history(risk, new)
                self.saved_alerts.update(a["id"] for a in new)
                self.last_saved = time.time()
            live_feed.add("Live · browser webcam", result)
            return {**result, "age_seconds": 0}
        finally:
            self.busy = False


class BusyError(Exception):
    """The previous set of pictures is still being analysed."""


class LiveMonitor:
    """One camera at a time."""

    def __init__(self):
        self.camera: dict | None = None
        self.reader: FrameReader | None = None
        self.task: asyncio.Task | None = None
        self.result: dict = {}
        self.error: str | None = None
        self.started_at = 0.0

    def start(self, camera: dict) -> None:
        self.stop()
        self.camera, self.result, self.error = camera, {}, None
        source = stream_source(camera)
        # A webcam is opened here, on the main thread, so macOS can show its permission question.
        self.reader = FrameReader(source)
        self.started_at = time.time()
        self.reader.start()
        self.task = asyncio.get_running_loop().create_task(self._analyse(self.reader, camera))

    def stop(self) -> None:
        if self.task:
            self.task.cancel()
        if self.reader:
            self.reader.close()
        self.task = self.reader = self.camera = None

    async def _analyse(self, reader: FrameReader, camera: dict) -> None:
        """Cut a short clip from the stream and analyse it exactly like an uploaded video."""
        folder = Path(settings.video_upload_dir) / "live"
        folder.mkdir(parents=True, exist_ok=True)
        number, previous, last_saved, saved_alerts = int(time.time()), 0, 0.0, set()
        while not reader.stopped.is_set():
            warming = not reader.number or time.time() - reader.first_at < WARMUP_SECONDS
            if warming or time.time() - reader.frame_at > STALE_SECONDS:
                await asyncio.sleep(0.2)
                continue
            try:
                previous, number = number, number + 1
                clip = folder / f"clip{id(reader)}.mp4"
                if not await asyncio.to_thread(record_clip, reader, clip):
                    self.error = "The camera picture is blank. Check the camera."
                    continue
                risk, window = await analyse_window(
                    clip, folder, number, previous, camera.get("area_m2"), CLIP_SAMPLES, settings.demo_frame_stride
                )
                self.number, self.result, self.error = number, window, None
                live_feed.add(f"Live · {camera.get('name') or 'camera'}", window)
                new = [a for a in twin_store.alerts if a["id"] not in saved_alerts]
                if new or time.time() - last_saved >= SNAPSHOT_EVERY:
                    await record_history(risk, new)
                    saved_alerts.update(a["id"] for a in new)
                    last_saved = time.time()
            except asyncio.CancelledError:
                raise
            except Exception as exc:  # noqa: BLE001
                logger.exception("live: analysis failed")
                self.error = f"Analysis failed: {exc}"
                await asyncio.sleep(2.0)

    def status(self) -> dict:
        if not self.reader or not self.camera:
            return {"state": "stopped", "camera": None, "result": None, "message": None}
        age = time.time() - self.reader.frame_at
        if not self.reader.number:
            state, message = "connecting", "Connecting to the camera…"
            if time.time() - self.started_at > 20:
                message = WEBCAM_HELP if isinstance(self.reader.source, int) else (
                    "Still no picture. Check the address, username and password, and that this computer can reach the camera."
                )
        elif age > STALE_SECONDS:
            state, message = "reconnecting", "Camera signal lost. Trying to reconnect…"
        else:
            state, message = "live", self.error
        return {
            "state": state,
            "message": message,
            "camera": public(self.camera),
            "result": {**self.result, "age_seconds": round(time.time() - self.result["analysed_at"])}
            if self.result
            else None,
        }

    def jpeg(self) -> bytes | None:
        frame = self.reader.frame if self.reader else None
        if frame is None or time.time() - self.reader.frame_at > STALE_SECONDS:
            return None
        scale = min(1.0, 960.0 / max(frame.shape[:2]))
        if scale < 1:
            frame = cv2.resize(frame, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
        ok, data = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 80])
        return data.tobytes() if ok else None


camera_store = CameraStore()
live_monitor = LiveMonitor()
browser_webcam = BrowserWebcam()
