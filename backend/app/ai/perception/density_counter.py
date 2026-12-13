"""Density-map crowd counting for scenes too dense for person-by-person detection.

Why this exists
---------------
In a stadium / festival / pilgrimage crowd every person is only a few pixels wide and heavily
occluded, so a detector like YOLO finds a handful of people out of thousands. Crowd-counting
networks avoid detection altogether: they predict a *density map* whose sum is the head count.

Model: DM-Count (VGG-19 backbone, Wang et al., NeurIPS 2020). The default "QNRF" weights are
trained on UCF-QNRF, a dataset of very dense crowds (up to ~12k people per image).

Weights (~86 MB) are fetched once from a GitHub release into ``backend/models/``.
"""

from __future__ import annotations

import logging
import os
import threading
import urllib.request
from functools import lru_cache
from pathlib import Path

import cv2
import numpy as np

from app.core.config import settings

logger = logging.getLogger(__name__)

WEIGHTS_URL = "https://github.com/tersekmatija/lwcc_weights/releases/download/v0.1/DM-Count_{name}.pth"
_MODELS_DIR = Path(__file__).resolve().parents[3] / "models"
_VGG19_CFG = [64, 64, "M", 128, 128, "M", 256, 256, 256, 256, "M", 512, 512, 512, 512, "M", 512, 512, 512, 512]
_MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
_STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)
_lock = threading.Lock()
NORMAL_SIDE = 1920
VERY_DENSE = 700  # found at normal size: trust the enlarged pass
HIDDEN_CROWD = 2.5  # or the enlarged pass finds this many times more people
DETAIL_SIDE = 5760  # frames are enlarged to this and read in tiles
TILE = 1024  # tile side fed to the network
DARK_MEAN = 90  # mean grey level below which a frame counts as a night shot
_BRIGHTEN = (((np.arange(256) / 255.0) ** 0.6) * 255).astype(np.uint8)


def _build_model():
    import torch.nn as nn

    layers: list = []
    c_in = 3
    for v in _VGG19_CFG:
        if v == "M":
            layers.append(nn.MaxPool2d(2, 2))
        else:
            layers += [nn.Conv2d(c_in, v, 3, padding=1), nn.ReLU(inplace=True)]
            c_in = v

    class DMCount(nn.Module):
        def __init__(self):
            super().__init__()
            self.features = nn.Sequential(*layers)
            self.reg_layer = nn.Sequential(
                nn.Conv2d(512, 256, 3, padding=1), nn.ReLU(inplace=True),
                nn.Conv2d(256, 128, 3, padding=1), nn.ReLU(inplace=True),
            )
            self.density_layer = nn.Sequential(nn.Conv2d(128, 1, 1), nn.ReLU())

        def forward(self, x):
            x = self.features(x)
            x = nn.functional.interpolate(x, scale_factor=2, mode="bilinear", align_corners=True)
            return self.density_layer(self.reg_layer(x))

    return DMCount()


def _ensure_weights(name: str) -> Path:
    _MODELS_DIR.mkdir(parents=True, exist_ok=True)
    path = _MODELS_DIR / f"DM-Count_{name}.pth"
    if path.exists() and path.stat().st_size > 10_000_000:
        return path
    url = WEIGHTS_URL.format(name=name)
    logger.info("density: downloading %s weights (~86 MB) -> %s", name, path)
    tmp = path.with_suffix(".part")
    with urllib.request.urlopen(url, timeout=120) as r, open(tmp, "wb") as f:  # noqa: S310 (fixed https URL)
        while True:
            chunk = r.read(1 << 20)
            if not chunk:
                break
            f.write(chunk)
    os.replace(tmp, path)
    return path


class ClipDetail:
    """Remembers, for one clip, whether the slow enlarged pass was ever needed. A camera view stays
    the same all clip long, so if the first few frames did not need it, the rest skip it (about 4x
    faster) and give the same counts."""

    LEARN_FRAMES = 3

    def __init__(self) -> None:
        self.votes: list[bool] = []

    @property
    def skip_detail(self) -> bool:
        return len(self.votes) >= self.LEARN_FRAMES and not any(self.votes)


class DensityCounter:
    """Estimate people count + density map for one BGR frame."""

    name = "dm-count"

    def __init__(self, weights: str | None = None, max_side: int | None = None, device: str | None = None):
        import torch

        self.weights = weights or settings.density_weights
        self.max_side = int(max_side or max(settings.density_max_side, DETAIL_SIDE))
        if device is None:
            if torch.cuda.is_available():
                device = "cuda"
            elif getattr(torch.backends, "mps", None) and torch.backends.mps.is_available():
                device = "mps"
            else:
                device = "cpu"
        self.device = device
        self._torch = torch
        model = _build_model()
        state = torch.load(_ensure_weights(self.weights), map_location="cpu")
        model.load_state_dict(state["model"] if isinstance(state, dict) and "model" in state else state)
        self.model = model.to(self.device).eval()
        logger.info("density: loaded DM-Count/%s on %s (max_side=%s)", self.weights, self.device, self.max_side)

    @property
    def label(self) -> str:
        return f"dm-count/{self.weights.lower()}"

    def estimate(self, frame_bgr: np.ndarray, clip: "ClipDetail | None" = None) -> tuple[float, np.ndarray]:
        """Return (total_count, density_map). The density map sums to the count and is at a lower
        resolution than the frame; use :func:`resize_density` to map it back onto the frame.

        Every frame is first read at normal size. The enlarged pass is used for a very dense crowd,
        or when it finds a crowd the normal pass could not see (tiny heads in a wide shot). On
        ordinary scenes it is ignored, because enlarging makes goods and clothes look like heads."""
        count, den = self._estimate_at(frame_bgr, min(NORMAL_SIDE, self.max_side))
        if self.max_side <= NORMAL_SIDE:
            return count, den
        if clip is not None and clip.skip_detail:
            return count, den
        big_count, big_den = self._estimate_at(frame_bgr, self.max_side)
        use_big = count >= VERY_DENSE or big_count > HIDDEN_CROWD * max(count, 100)
        if clip is not None:
            clip.votes.append(use_big)
        if use_big:
            return big_count, big_den
        return count, den

    def _estimate_at(self, frame_bgr: np.ndarray, side: int) -> tuple[float, np.ndarray]:
        """One counting pass with the frame's long side scaled to ``side``, read in tiles. Dim
        (night) frames are brightened first."""
        h, w = frame_bgr.shape[:2]
        # never enlarge more than 2x: beyond that there is no new detail to find
        scale = min(side / float(max(h, w)), 2.0)
        nw, nh = max(32, int(round(w * scale))), max(32, int(round(h * scale)))
        if (nw, nh) != (w, h):
            frame_bgr = cv2.resize(frame_bgr, (nw, nh), interpolation=cv2.INTER_AREA if scale < 1 else cv2.INTER_CUBIC)
        if float(cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2GRAY).mean()) < DARK_MEAN:
            frame_bgr = cv2.LUT(frame_bgr, _BRIGHTEN)

        full = np.zeros((max(1, nh // 8), max(1, nw // 8)), dtype=np.float32)
        xs = np.linspace(0, nw, int(np.ceil(nw / TILE)) + 1).astype(int)
        ys = np.linspace(0, nh, int(np.ceil(nh / TILE)) + 1).astype(int)
        for y0, y1 in zip(ys[:-1], ys[1:]):
            for x0, x1 in zip(xs[:-1], xs[1:]):
                den = self._forward(frame_bgr[y0:y1, x0:x1])
                # this tile's slot in the stitched map
                u0, u1 = x0 * full.shape[1] // nw, x1 * full.shape[1] // nw
                v0, v1 = y0 * full.shape[0] // nh, y1 * full.shape[0] // nh
                full[v0:v1, u0:u1] = resize_density(den, u1 - u0, v1 - v0)
        return float(full.sum()), full

    def _forward(self, tile_bgr: np.ndarray) -> np.ndarray:
        torch = self._torch
        rgb = cv2.cvtColor(tile_bgr, cv2.COLOR_BGR2RGB).astype(np.float32) / 255.0
        rgb = (rgb - _MEAN) / _STD
        x = torch.from_numpy(rgb.transpose(2, 0, 1)).unsqueeze(0).to(self.device)
        with _lock, torch.inference_mode():
            return self.model(x)[0, 0].float().cpu().numpy()


def resize_density(den: np.ndarray, width: int, height: int) -> np.ndarray:
    """Resize a density map to (height, width) while preserving its sum (total count)."""
    total = float(den.sum())
    out = cv2.resize(den, (width, height), interpolation=cv2.INTER_LINEAR)
    s = float(out.sum())
    if s > 1e-9 and total > 0:
        out *= total / s
    return out


def zone_counts_from_density(den: np.ndarray, label_map: np.ndarray, codes: list[str]) -> dict[str, float]:
    """Sum a density map inside each zone. ``label_map`` has the same shape and holds zone indexes."""
    out: dict[str, float] = {}
    for i, code in enumerate(codes):
        out[code] = float(den[label_map == i].sum())
    return out


def heatmap_overlay(frame_bgr: np.ndarray, den: np.ndarray, alpha: float = 0.45) -> np.ndarray:
    """Blend a JET heatmap of the density map onto the frame (for operator proof video)."""
    h, w = frame_bgr.shape[:2]
    d = cv2.resize(den, (w, h), interpolation=cv2.INTER_LINEAR)
    d = cv2.GaussianBlur(d, (0, 0), max(2.0, w / 240.0))
    hi = float(np.percentile(d, 99.5)) or 1.0
    norm = np.clip(d / hi, 0.0, 1.0)
    heat = cv2.applyColorMap((norm * 255).astype(np.uint8), cv2.COLORMAP_JET)
    mask = (norm > 0.04).astype(np.float32)[..., None]
    return (frame_bgr * (1 - alpha * mask) + heat * (alpha * mask)).astype(np.uint8)


@lru_cache(maxsize=1)
def get_density_counter() -> DensityCounter:
    return DensityCounter()
