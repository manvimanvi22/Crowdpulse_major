"""Appearance fingerprints for people (whole body, never faces).

Used to give a person the same ID number when the tracker loses them and they come back, or
when two people cross paths. Two ways to make a fingerprint:

* a ReID network (for example OSNet) saved as an ONNX file. Put it at ``backend/models/reid.onnx``
  or point ``REID_MODEL_PATH`` at it. Used automatically when the file exists and loads.
* a built-in fingerprint made from the colours of head, body and legs. Needs no download.

Both give a unit-length vector, so the similarity of two people is a plain dot product.
"""

from __future__ import annotations

import logging
from pathlib import Path

import cv2
import numpy as np

from app.core.config import settings

logger = logging.getLogger(__name__)

_MODELS_DIR = Path(__file__).resolve().parents[3] / "models"
_PARTS = ((0.00, 0.18, 0.5), (0.18, 0.55, 1.0), (0.55, 1.00, 1.0))  # head, body, legs (top, bottom, weight)
_H_BINS, _S_BINS, _V_BINS = 12, 3, 3
_MIN_W, _MIN_H = 6, 12


def _clip_box(bbox, w: int, h: int) -> tuple[int, int, int, int] | None:
    x1, y1, x2, y2 = (int(round(float(v))) for v in bbox)
    x1, y1, x2, y2 = max(0, x1), max(0, y1), min(w, x2), min(h, y2)
    if x2 - x1 < _MIN_W or y2 - y1 < _MIN_H:
        return None
    return x1, y1, x2, y2


def _fingerprint(crop_bgr: np.ndarray) -> np.ndarray:
    """Colour fingerprint of one person: hue/saturation/brightness histograms of head, body and legs."""
    h, w = crop_bgr.shape[:2]
    cx0, cx1 = int(w * 0.15), max(int(w * 0.15) + 1, int(w * 0.85))  # centre of the box: less background
    small = cv2.resize(crop_bgr[:, cx0:cx1], (24, 64), interpolation=cv2.INTER_AREA)
    hsv = cv2.cvtColor(small, cv2.COLOR_BGR2HSV)
    chunks: list[np.ndarray] = []
    for top, bottom, weight in _PARTS:
        part = hsv[int(64 * top): max(int(64 * top) + 1, int(64 * bottom))]
        hist = cv2.calcHist(
            [part], [0, 1, 2], None, [_H_BINS, _S_BINS, _V_BINS], [0, 180, 0, 256, 0, 256]
        ).ravel().astype(np.float32)
        total = float(hist.sum())
        if total > 0:
            hist /= total
        chunks.append(np.sqrt(hist) * weight)  # square root: dot product = Bhattacharyya similarity
    vec = np.concatenate(chunks)
    n = float(np.linalg.norm(vec))
    return vec / n if n > 1e-9 else vec


class _OnnxReid:
    """Any ReID network exported to ONNX (input: 1 image, output: one feature vector)."""

    def __init__(self, path: Path) -> None:
        import onnxruntime as ort

        self.session = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
        inp = self.session.get_inputs()[0]
        self.name = inp.name
        shape = inp.shape
        self.height = int(shape[2]) if isinstance(shape[2], int) else 256
        self.width = int(shape[3]) if isinstance(shape[3], int) else 128
        self.mean = np.array([0.485, 0.456, 0.406], dtype=np.float32)
        self.std = np.array([0.229, 0.224, 0.225], dtype=np.float32)
        probe = self._run([np.zeros((self.height, self.width, 3), dtype=np.uint8)])
        if probe.ndim != 2 or probe.shape[1] < 8:
            raise ValueError(f"unexpected ReID output shape {probe.shape}")

    def _run(self, crops_bgr: list[np.ndarray]) -> np.ndarray:
        batch = []
        for c in crops_bgr:
            rgb = cv2.cvtColor(cv2.resize(c, (self.width, self.height)), cv2.COLOR_BGR2RGB)
            batch.append(((rgb.astype(np.float32) / 255.0 - self.mean) / self.std).transpose(2, 0, 1))
        out = self.session.run(None, {self.name: np.stack(batch).astype(np.float32)})[0]
        return np.asarray(out, dtype=np.float32).reshape(len(crops_bgr), -1)

    def embed(self, crops_bgr: list[np.ndarray]) -> np.ndarray:
        out = self._run(crops_bgr)
        norms = np.linalg.norm(out, axis=1, keepdims=True)
        return out / np.maximum(norms, 1e-9)


class AppearanceEmbedder:
    """Fingerprint for every person box in a frame. ``method`` is "reid-onnx" or "colour"."""

    def __init__(self) -> None:
        self.method = "colour"
        self._net: _OnnxReid | None = None
        path = self._find_model()
        if path is not None:
            try:
                self._net = _OnnxReid(path)
                self.method = "reid-onnx"
                logger.info("ReID: using %s", path.name)
            except Exception as exc:  # noqa: BLE001
                logger.warning("ReID model %s could not be used (%s); using colour fingerprint", path.name, exc)

    @staticmethod
    def _find_model() -> Path | None:
        if not settings.reid_enabled:
            return None
        if settings.reid_model_path:
            p = Path(settings.reid_model_path).expanduser()
            return p if p.exists() else None
        for name in ("reid.onnx", "osnet.onnx"):
            p = _MODELS_DIR / name
            if p.exists():
                return p
        return None

    def embed(self, frame_bgr: np.ndarray, boxes: list) -> np.ndarray:
        """Return an (n, d) array, one row per box (all zeros for a box too small to read)."""
        h, w = frame_bgr.shape[:2]
        crops: list[np.ndarray | None] = []
        for b in boxes:
            c = _clip_box(b, w, h)
            crops.append(None if c is None else frame_bgr[c[1]:c[3], c[0]:c[2]])
        good = [c for c in crops if c is not None]
        if self._net is not None and good:
            try:
                net_out = self._net.embed(good)
                dim = net_out.shape[1]
                out = np.zeros((len(boxes), dim), dtype=np.float32)
                it = iter(net_out)
                for i, c in enumerate(crops):
                    if c is not None:
                        out[i] = next(it)
                return out
            except Exception as exc:  # noqa: BLE001
                logger.warning("ReID model failed (%s); switching to colour fingerprint", exc)
                self._net = None
                self.method = "colour"
        dim = 3 * _H_BINS * _S_BINS * _V_BINS
        out = np.zeros((len(boxes), dim), dtype=np.float32)
        for i, c in enumerate(crops):
            if c is not None:
                out[i] = _fingerprint(c)
        return out
