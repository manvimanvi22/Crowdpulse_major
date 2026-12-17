"""Final person ID numbers for a whole clip.

The frame-by-frame tracker (tracker.py) decides which boxes are shown. It can still give one person
several numbers (they left and came back, or two people swapped while crossing). This module runs
once the whole clip has been tracked and fixes the numbering:

1. cut a track where the person's appearance clearly changes (a swap while crossing),
2. join pieces that belong to the same person, using appearance, where the person was last seen and
   how long they were gone (never two pieces that share a frame, so one frame never shows an ID twice),
3. number the people 1, 2, 3 ... in the order they first appear. A number is used once and never again.

The boxes are not touched, only their numbers, so people counts per frame stay exactly the same.
"""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np


@dataclass
class Obs:
    k: int  # index of the processed frame
    tid: int  # number from the frame-by-frame tracker
    bbox: tuple[float, float, float, float]
    emb: np.ndarray | None  # unit-length appearance vector, or None when it could not be made


@dataclass
class _Frag:
    obs: list[Obs]
    frames: set[int] = field(default_factory=set)

    @property
    def k_first(self) -> int:
        return self.obs[0].k

    @property
    def k_last(self) -> int:
        return self.obs[-1].k


def _foot(b) -> np.ndarray:
    return np.array([(b[0] + b[2]) / 2.0, b[3]], dtype=np.float64)


def _unit(v: np.ndarray) -> np.ndarray:
    n = float(np.linalg.norm(v))
    return v / n if n > 1e-9 else v


def _mean_emb(obs: list[Obs]) -> np.ndarray | None:
    vs = [o.emb for o in obs if o.emb is not None]
    return _unit(np.mean(vs, axis=0)) if vs else None


def _touches_border(b, w: int, h: int) -> bool:
    m = 0.05 * max(w, h)
    return b[0] <= m or b[2] >= w - m or b[1] <= m or b[3] >= h - m


def _calibrate(frames: list[list[Obs]], tracks: dict[int, list[Obs]], default_tau: float):
    """Learn from this clip how alike the same person looks (consecutive sightings in one track) and
    how alike different people look (two boxes in one frame). Returns (tau, tau_split, weak)."""
    pos: list[float] = []
    for seq in tracks.values():
        for a, b in zip(seq, seq[1:]):
            if a.emb is not None and b.emb is not None and b.k - a.k <= 2:
                pos.append(float(np.dot(a.emb, b.emb)))
    neg: list[float] = []
    for fr in frames:
        usable = [o for o in fr if o.emb is not None]
        for i in range(len(usable)):
            for j in range(i + 1, len(usable)):
                neg.append(float(np.dot(usable[i].emb, usable[j].emb)))
        if len(neg) > 6000:
            break
    if len(pos) < 12 or len(neg) < 12:
        return default_tau, max(0.3, default_tau - 0.25), False
    pos_lo = float(np.percentile(pos, 10))
    neg_hi = float(np.percentile(neg, 90))
    sep = pos_lo - neg_hi
    if sep < 0.04:
        return default_tau, 0.0, True  # people look too alike (uniforms): do not trust appearance
    # "same person" must beat what different people in this clip score, with a margin. Sightings of the
    # same person a few seconds apart look a bit less alike than consecutive ones, so the bar is
    # well below the consecutive-frame level.
    tau = float(np.clip(neg_hi + 0.3 * sep, 0.30, 0.95))
    tau_split = float(np.clip(neg_hi + 0.15 * sep, 0.25, tau - 0.05))
    return tau, tau_split, False


def _split_tracks(tracks: dict[int, list[Obs]], tau_split: float) -> list[list[Obs]]:
    """Cut a track where the 2 sightings after a point look clearly unlike the 2 before it."""
    out: list[list[Obs]] = []
    for seq in tracks.values():
        cuts: list[tuple[float, int]] = []
        for i in range(2, len(seq) - 1):
            window = seq[i - 2: i + 2]
            if any(o.emb is None for o in window):
                continue
            prev_m = _unit(np.mean([seq[i - 2].emb, seq[i - 1].emb], axis=0))
            next_m = _unit(np.mean([seq[i].emb, seq[i + 1].emb], axis=0))
            s = float(np.dot(prev_m, next_m))
            if s < tau_split:
                cuts.append((s, i))
        chosen: list[int] = []
        for s, i in sorted(cuts):
            if all(abs(i - c) >= 3 for c in chosen):
                chosen.append(i)
        prev = 0
        for c in sorted(chosen):
            out.append(seq[prev:c])
            prev = c
        out.append(seq[prev:])
    return [f for f in out if f]


def resolve_identities(
    frames: list[list[Obs]],
    *,
    fps_eff: float,
    frame_w: int,
    frame_h: int,
    max_gap_sec: float = 6.0,
    use_appearance: bool = True,
    default_tau: float = 0.85,
) -> tuple[dict[tuple[int, int], int], dict]:
    """Return ({(frame index, tracker number): final ID}, info)."""
    tracks: dict[int, list[Obs]] = {}
    for fr in frames:
        for o in fr:
            tracks.setdefault(o.tid, []).append(o)
    for seq in tracks.values():
        seq.sort(key=lambda o: o.k)
    if not tracks:
        return {}, {"ids": 0}

    if not use_appearance:
        for seq in tracks.values():
            for o in seq:
                o.emb = None
    tau, tau_split, weak = _calibrate(frames, tracks, default_tau) if use_appearance else (default_tau, 0.0, True)
    pieces = _split_tracks(tracks, tau_split) if (use_appearance and not weak) else [list(s) for s in tracks.values()]
    frags = [_Frag(p, {o.k for o in p}) for p in pieces]
    n_splits = len(frags) - len(tracks)

    max_gap = max(3, int(round(max_gap_sec * max(fps_eff, 0.5))))
    info_f = []
    for f in frags:
        tail = f.obs[-3:]
        head = f.obs[:3]
        feet = [_foot(o.bbox) for o in tail]
        if len(tail) >= 2 and tail[-1].k > tail[0].k:
            vel = (feet[-1] - feet[0]) / float(tail[-1].k - tail[0].k)
        else:
            vel = np.zeros(2)
        info_f.append(
            {
                "tail": _mean_emb(tail), "head": _mean_emb(head), "mean": _mean_emb(f.obs),
                "foot_last": feet[-1], "foot_first": _foot(f.obs[0].bbox), "vel": vel,
                "h": float(np.mean([max(1.0, o.bbox[3] - o.bbox[1]) for o in tail])),
                "border_end": _touches_border(f.obs[-1].bbox, frame_w, frame_h),
                "border_start": _touches_border(f.obs[0].bbox, frame_w, frame_h),
            }
        )

    cands: list[tuple[float, int, int]] = []
    for xi, fx in enumerate(frags):
        ix = info_f[xi]
        for yi, fy in enumerate(frags):
            if xi == yi or fy.k_first <= fx.k_last:
                continue
            g = fy.k_first - fx.k_last
            if g > max_gap:
                continue
            iy = info_f[yi]
            pred = ix["foot_last"] + ix["vel"] * g
            d = float(np.linalg.norm(pred - iy["foot_first"])) / ix["h"]
            gate = min(4.0, 1.0 + 0.5 * (g - 1))
            border_both = ix["border_end"] and iy["border_start"]
            sim = None
            if ix["tail"] is not None and iy["head"] is not None and ix["mean"] is not None and iy["mean"] is not None:
                sim = 0.5 * (float(np.dot(ix["tail"], iy["head"])) + float(np.dot(ix["mean"], iy["mean"])))
            if use_appearance and not weak and sim is not None:
                need = tau + min(0.05, 0.005 * (g / max(fps_eff, 0.5)))  # slightly stricter the longer they were gone
                if g <= 2 and d <= 0.5:
                    need = tau - 0.05  # right where they were a moment ago
                if sim < need or not (d <= gate or border_both):
                    continue
                cost = 0.5 * min(d / gate, 1.5) + 0.5 * (1.0 - sim)
            else:
                if g > 2 or d > gate:
                    continue  # no usable appearance: only trust "same place, right away"
                cost = 0.5 * min(d / gate, 1.5) + 0.25
            cands.append((cost, xi, yi))
    cands.sort()

    parent = list(range(len(frags)))
    chain_frames: list[set[int]] = [set(f.frames) for f in frags]
    has_succ = [False] * len(frags)
    has_pred = [False] * len(frags)

    def find(a: int) -> int:
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    n_links = 0
    for _cost, xi, yi in cands:
        if has_succ[xi] or has_pred[yi]:
            continue
        rx, ry = find(xi), find(yi)
        if rx == ry or chain_frames[rx] & chain_frames[ry]:
            continue  # same person twice in one frame is not allowed
        parent[ry] = rx
        chain_frames[rx] |= chain_frames[ry]
        has_succ[xi] = True
        has_pred[yi] = True
        n_links += 1

    chains: dict[int, list[Obs]] = {}
    for fi, f in enumerate(frags):
        chains.setdefault(find(fi), []).extend(f.obs)
    order = []
    for root, obs in chains.items():
        first = min(obs, key=lambda o: (o.k, (o.bbox[0] + o.bbox[2]) / 2.0, o.bbox[1]))
        order.append(((first.k, (first.bbox[0] + first.bbox[2]) / 2.0, first.bbox[1]), root))
    order.sort()
    mapping: dict[tuple[int, int], int] = {}
    for new_id, (_key, root) in enumerate(order, start=1):
        for o in chains[root]:
            mapping[(o.k, o.tid)] = new_id
    info = {
        "ids": len(order), "raw_tracks": len(tracks), "splits": n_splits, "links": n_links,
        "tau": round(tau, 3), "appearance_weak": weak,
    }
    return mapping, info
