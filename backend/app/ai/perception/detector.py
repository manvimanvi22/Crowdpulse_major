"""Person detection engines for CCTV frames.

Primary: Ultralytics YOLO nano (yolov8n) — small/fast for demos
Fallback: OpenCV HOG pedestrian detector (CPU-friendly)
Both engines are cached in-process via lru_cache.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from functools import lru_cache
from typing import Any

import numpy as np

from app.core.config import settings

logger = logging.getLogger(__name__)


@dataclass
class Detection:
    bbox: list[float]  # x1,y1,x2,y2
    confidence: float
    class_name: str = "person"


@dataclass
class EngineInfo:
    name: str
    backend: str


class PersonDetector:
    def detect(self, frame: np.ndarray) -> list[Detection]:
        raise NotImplementedError

    @property
    def info(self) -> EngineInfo:
        raise NotImplementedError


def resolve_yolo_device(setting: str | None = None) -> str | None:
    """Pick where YOLO runs. "auto" = Nvidia GPU, else Apple GPU, else CPU. An explicit value is used as given."""
    want = (settings.yolo_device if setting is None else setting or "").strip().lower()
    if want and want != "auto":
        return want
    try:
        import os

        import torch

        if torch.cuda.is_available():
            return "cuda:0"
        mps = getattr(torch.backends, "mps", None)
        if mps is not None and mps.is_available():
            os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")  # unsupported ops fall back to CPU
            return "mps"
    except Exception:  # noqa: BLE001
        pass
    return "cpu"


def _onnx_model_for(model, name: str, imgsz: int) -> str | None:
    """Return a cached ONNX copy of a .pt model, exporting it once on first use. None if it cannot be made."""
    import shutil
    from pathlib import Path

    if name.lower().endswith(".onnx"):
        return name
    if not name.lower().endswith(".pt"):
        return None
    src = Path(str(getattr(model, "ckpt_path", "") or name))
    target = src.with_name(f"{src.stem}_{imgsz}d.onnx")
    if target.exists() and target.stat().st_size > 0 and target.stat().st_mtime >= src.stat().st_mtime:
        return str(target)
    logger.info("Exporting %s to ONNX once (%s) ...", src.name, target.name)
    out = model.export(format="onnx", imgsz=imgsz, dynamic=True, simplify=False, half=False, verbose=False)
    out_path = Path(str(out))
    if out_path != target:
        shutil.move(str(out_path), str(target))
    return str(target)


class YoloPersonDetector(PersonDetector):
    def __init__(
        self,
        model_name: str | None = None,
        conf: float | None = None,
        imgsz: int | None = None,
        iou: float | None = None,
    ):
        from ultralytics import YOLO  # type: ignore

        self._name = model_name or settings.yolo_model_name
        self.conf = conf if conf is not None else settings.yolo_conf
        self.imgsz = imgsz if imgsz is not None else settings.yolo_imgsz
        self.iou = iou if iou is not None else settings.yolo_iou
        self._device: str | None = resolve_yolo_device()
        logger.info("YOLO device: %s", self._device)
        self.model = YOLO(self._name)
        self._backend = "ultralytics-yolo"
        self._maybe_use_onnx(YOLO)

    def _maybe_use_onnx(self, YOLO) -> None:
        """On CPU, run the same model through ONNX Runtime (about 1.5x faster, same counts). Any problem -> keep PyTorch."""
        mode = (settings.yolo_engine or "auto").strip().lower()
        if mode == "torch" or self._device != "cpu":
            return
        try:
            import onnxruntime  # noqa: F401

            path = _onnx_model_for(self.model, self._name, self.imgsz)
            if not path:
                return
            onnx_model = YOLO(path, task="detect")
            onnx_model.predict(np.zeros((self.imgsz, self.imgsz, 3), dtype=np.uint8), imgsz=self.imgsz, device="cpu", verbose=False)
            self.model = onnx_model
            self._backend = "ultralytics-yolo-onnx"
            logger.info("YOLO engine: ONNX Runtime (%s)", path)
        except Exception as exc:  # noqa: BLE001
            logger.warning("ONNX engine unavailable (%s); using PyTorch", exc)

    @property
    def info(self) -> EngineInfo:
        return EngineInfo(name=self._name, backend=self._backend)

    def _predict(self, frame: np.ndarray):
        kwargs = dict(
            conf=self.conf,
            iou=self.iou,
            classes=[0],  # person only
            imgsz=self.imgsz,
            max_det=200,
            verbose=False,
        )
        device = self._device
        if device:
            kwargs["device"] = device
        try:
            return self.model.predict(frame, **kwargs)
        except Exception as exc:  # noqa: BLE001
            if not device or device == "cpu":
                raise
            logger.warning("YOLO device %r failed (%s); switching to CPU", device, exc)
            self._device = "cpu"
            kwargs["device"] = "cpu"
            return self.model.predict(frame, **kwargs)

    def detect(self, frame: np.ndarray) -> list[Detection]:
        results = self._predict(frame)
        out: list[Detection] = []
        if not results:
            return out
        boxes = results[0].boxes
        if boxes is None:
            return out
        for i in range(len(boxes)):
            xyxy = boxes.xyxy[i].tolist()
            conf = float(boxes.conf[i])
            out.append(Detection(bbox=xyxy, confidence=conf))
        return out


class HogPersonDetector(PersonDetector):
    """OpenCV HOG + SVM pedestrian detector (CPU-friendly fallback)."""

    def __init__(self):
        import cv2

        self.cv2 = cv2
        self.hog = cv2.HOGDescriptor()
        self.hog.setSVMDetector(cv2.HOGDescriptor_getDefaultPeopleDetector())

    @property
    def info(self) -> EngineInfo:
        return EngineInfo(name="hog-pedestrian", backend="opencv")

    def detect(self, frame: np.ndarray) -> list[Detection]:
        # Downscale large frames for demo speed; HOG is expensive on full HD
        h, w = frame.shape[:2]
        scale = 1.0
        img = frame
        target = 480
        if max(h, w) > target:
            scale = target / max(h, w)
            img = self.cv2.resize(frame, (int(w * scale), int(h * scale)))
        elif max(h, w) < 360:
            scale = 360 / max(h, w)
            img = self.cv2.resize(frame, (int(w * scale), int(h * scale)))
        # Larger stride / scale step = fewer windows = faster
        rects, weights = self.hog.detectMultiScale(
            img, winStride=(16, 16), padding=(8, 8), scale=1.1
        )
        out: list[Detection] = []
        inv = 1.0 / scale if scale else 1.0
        for (x, y, bw, bh), weight in zip(rects, weights):
            x1, y1 = x * inv, y * inv
            x2, y2 = (x + bw) * inv, (y + bh) * inv
            out.append(
                Detection(bbox=[float(x1), float(y1), float(x2), float(y2)], confidence=float(weight))
            )
        return out


@lru_cache(maxsize=1)
def get_person_detector() -> PersonDetector:
    try:
        det = YoloPersonDetector()
        logger.info(
            "Loaded YOLO person detector model=%s imgsz=%s conf=%s",
            settings.yolo_model_name,
            settings.yolo_imgsz,
            settings.yolo_conf,
        )
        return det
    except Exception as exc:  # noqa: BLE001
        logger.warning("YOLO unavailable (%s). Falling back to OpenCV HOG.", exc)
        return HogPersonDetector()


def detector_status() -> dict[str, Any]:
    det = get_person_detector()
    return {
        "engine": det.info.name,
        "backend": det.info.backend,
        "yolo_model": settings.yolo_model_name,
        "yolo_imgsz": settings.yolo_imgsz,
        "yolo_conf": settings.yolo_conf,
        "yolo_iou": settings.yolo_iou,
        "demo_frame_stride": settings.demo_frame_stride,
        "demo_max_frames": settings.demo_max_frames,
    }


def warm_detector() -> dict[str, Any]:
    """Force-load detector into memory (startup warmup)."""
    return detector_status()
