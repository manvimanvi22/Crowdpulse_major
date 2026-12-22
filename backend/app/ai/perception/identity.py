"""Final person ID numbers for a whole clip.

The frame-by-frame tracker (tracker.py) decides which boxes are shown. It can still give one person
several numbers (they left and came back, or two people swapped while crossing). This module runs
once the whole clip has been tracked and fixes the numbering:

1. give two tracks that exchanged people while crossing their own person back,
2. cut a track where the person's appearance clearly changes,
3. drop the extra box where the detector boxed one person twice for a moment,
4. join pieces that belong to the same person, using appearance, where the person was last seen and
   how long they were gone (never two pieces that share a frame, so one frame never shows an ID twice),
5. drop IDs that are not convincing as a person (see ``_is_person``), so a cat or a cart is not counted,
6. number the people 1, 2, 3 ... in the order they first appear. A number is used once and never again.

Places are compared relative to the background when the camera's pan is known, so a person is not thought to
have moved because the camera did.

A box that was dropped is missing from the returned mapping; the caller leaves it out of the drawing and of
every count.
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
    conf: float = 1.0  # detector confidence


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


_JOIN_MARGIN = 0.05  # how much better the best match must be than the next one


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


# A real person is detected with fair confidence at least once, or stays in view. Things mistaken for a person
# (a cat, the handle of a cart) are faint AND flicker. Confidence alone cannot tell them apart: a person at the
# edge of the picture can score just as low, but is there frame after frame. Shape is a second check only,
# because a sitting cat is taller than wide too.
_SURE_CONF = 0.40
_MIN_FAINT_FRAMES = 3  # in a row
_MIN_FAINT_HEIGHT_TO_WIDTH = 1.3


def _is_person(obs: list[Obs]) -> bool:
    """Does this final ID look like a person? Only faint IDs (never above _SURE_CONF) can be refused."""
    if max(o.conf for o in obs) >= _SURE_CONF:
        return True
    shape = float(np.median([(o.bbox[3] - o.bbox[1]) / max(1.0, o.bbox[2] - o.bbox[0]) for o in obs]))
    run = best = 1  # longest stretch of processed frames in a row
    ks = sorted({o.k for o in obs})
    for a, b in zip(ks, ks[1:]):
        run = run + 1 if b == a + 1 else 1
        best = max(best, run)
    return best >= _MIN_FAINT_FRAMES and shape >= _MIN_FAINT_HEIGHT_TO_WIDTH


def _calibrate(frames: list[list[Obs]], tracks: dict[int, list[Obs]], default_tau: float):
    """Learn from this clip how alike the same person looks (consecutive sightings in one track) and
    how alike different people look (two boxes in one frame). Returns (tau, tau_far, tau_alone,
    tau_split, weak): tau to join pieces right next to each other, tau_far (stricter) to give an old ID back after
    a gap, tau_alone (strictest) when only the appearance speaks for it, not the place."""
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
        return default_tau, default_tau, default_tau, max(0.3, default_tau - 0.25), False
    pos_lo = float(np.percentile(pos, 10))
    neg_hi = float(np.percentile(neg, 90))
    sep = pos_lo - neg_hi
    if sep < 0.04:
        return default_tau, default_tau, default_tau, 0.0, True  # people look too alike (uniforms): do not trust appearance
    # "same person" must beat what different people in this clip score, with a margin. Sightings of the
    # same person a few seconds apart look a bit less alike than consecutive ones, so the bar is
    # well below the consecutive-frame level.
    tau = float(np.clip(neg_hi + 0.3 * sep, 0.30, 0.95))
    tau_split = float(np.clip(neg_hi + 0.15 * sep, 0.25, tau - 0.05))
    # Somebody else in similar clothes can pass tau once there are many people to choose from, so a person who
    # was out of sight must look clearly more like themselves than like a stranger.
    tau_far = float(np.clip(neg_hi + 0.6 * sep, tau, 0.95))
    # Out at one edge of the picture and in at another: as alike as the same person from one frame to the next.
    tau_alone = float(np.clip(pos_lo, tau_far, 0.95))
    return tau, tau_far, tau_alone, tau_split, False


_SWAP_WINDOW = 4  # sightings compared on each side of a possible swap
_SWAP_SKIP = (0, 4)  # frames left out on each side: people who cross slowly share their boxes for a while
_SWAP_MARGIN = 0.15  # how much better (per person) the exchanged reading must be


def _undo_swaps(tracks: dict[int, list[Obs]], tau: float, ground) -> int:
    """When two people cross, the tracker can carry on with the wrong one. While they overlap, a box shows both,
    so neither track changes suddenly and ``_split_tracks`` sees nothing. Comparing the two tracks with each
    other does show it: what A looked like before matches B afterwards, and the other way round."""

    def sides(seq: list[Obs], k: int, skip: int):
        reach = skip + 2 * _SWAP_WINDOW
        return ([o for o in seq if k - reach < o.k <= k - skip][-_SWAP_WINDOW:],
                [o for o in seq if k + skip < o.k <= k + reach][:_SWAP_WINDOW])

    swapped: list[tuple[int, int, int]] = []  # one crossing is corrected once, never back and forth

    def best_swap():
        best = None
        tids = sorted(tracks)
        for n, a in enumerate(tids):
            for b in tids[n + 1:]:
                sa, sb = tracks[a], tracks[b]
                for k in range(max(sa[0].k, sb[0].k), min(sa[-1].k, sb[-1].k)):
                    if any({a, b} == {p, q} and abs(k - j) <= 2 * _SWAP_WINDOW for p, q, j in swapped):
                        continue
                    last_a = next((o for o in reversed(sa) if o.k <= k), None)
                    last_b = next((o for o in reversed(sb) if o.k <= k), None)
                    if last_a is None or last_b is None or min(last_a.k, last_b.k) < k - 2 * _SWAP_WINDOW:
                        continue
                    size = max(1.0, *(o.bbox[3] - o.bbox[1] for o in (last_a, last_b)))
                    if float(np.linalg.norm(ground(last_a) - ground(last_b))) > size:
                        continue  # they were not next to each other, so they cannot have been mixed up
                    for skip in _SWAP_SKIP:
                        parts = (*sides(sa, k, skip), *sides(sb, k, skip))
                        if any(len(p) < 2 for p in parts):
                            continue
                        a0, a1, b0, b1 = (_mean_emb(p) for p in parts)
                        if any(e is None for e in (a0, a1, b0, b1)):
                            continue
                        keep_a, keep_b, a_to_b, b_to_a = (float(x @ y) for x, y in ((a0, a1), (b0, b1), (a0, b1), (b0, a1)))
                        gain = a_to_b + b_to_a - keep_a - keep_b
                        if (gain >= 2 * _SWAP_MARGIN and a_to_b > keep_a and b_to_a > keep_b
                                and a_to_b + b_to_a >= 2 * tau and (best is None or gain > best[0])):
                            best = (gain, a, b, k)
        return best

    done = 0
    while done < len(tracks):
        best = best_swap()
        if best is None:
            break
        _gain, a, b, k = best
        sa, sb = tracks[a], tracks[b]
        tracks[a] = [o for o in sa if o.k <= k] + [o for o in sb if o.k > k]
        tracks[b] = [o for o in sb if o.k <= k] + [o for o in sa if o.k > k]
        swapped.append((a, b, k))
        done += 1
    return done


_DOUBLE_MAX_FRAMES = 3  # a detector double lasts a moment; two people next to each other last longer
_DOUBLE_OVERLAP = 0.3  # share of the smaller box that lies inside the other one, in every shared frame
_DOUBLE_INSIDE = 0.5  # the same, when nothing but the overlap says it is a double


def _inside(a, b) -> float:
    iw, ih = min(a[2], b[2]) - max(a[0], b[0]), min(a[3], b[3]) - max(a[1], b[1])
    small = min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1]))
    return max(0.0, iw) * max(0.0, ih) / max(small, 1e-9)


def _drop_double_boxes(pieces: list[list[Obs]], tau: float, tau_far: float, ground) -> tuple[list[list[Obs]], int]:
    """The detector sometimes puts two boxes on one person for a moment (whole body and upper body).

    * A whole piece of at most 3 boxes, each largely inside the same other track, is an extra box: leave it out.
    * A piece that starts on top of another one just as that one ends is the tracker moving over to the second
      box. Drop the shared boxes of the new piece and let the rest continue the first one."""

    def apart(p: Obs, q: Obs) -> float:
        """Distance at the feet or at the head, whichever fits: the lower body may be hidden in one box."""
        feet = ground(p) - ground(q)
        up = np.array([0.0, (p.bbox[3] - p.bbox[1]) - (q.bbox[3] - q.bbox[1])])
        return float(min(np.linalg.norm(feet), np.linalg.norm(feet - up)))

    pieces = [list(p) for p in pieces]
    dropped = 0
    for y in sorted(range(len(pieces)), key=lambda i: len(pieces[i])):
        for x in range(len(pieces)):
            py, px = pieces[y], pieces[x]
            if x == y or not px or not py or len(py) > len(px) and px[0].k > py[0].k:
                continue
            at = {o.k: o for o in px}
            both = [(at[o.k], o) for o in py if o.k in at]
            if not 1 <= len(both) <= _DOUBLE_MAX_FRAMES:
                continue
            lap = min(_inside(p.bbox, q.bbox) for p, q in both)
            ex, ey = _mean_emb(px), _mean_emb(py)
            if ex is None or ey is None or lap < _DOUBLE_OVERLAP:
                continue
            s = float(ex @ ey)
            if len(both) == len(py):
                if len(px) > len(py) and lap >= _DOUBLE_INSIDE and s >= tau_far:
                    dropped += len(py)
                    pieces[y] = []
            elif px[0].k < py[0].k and py[0].k == both[0][1].k and px[-1].k == both[-1][1].k:
                rest = py[len(both):]
                size = max(1.0, px[-1].bbox[3] - px[-1].bbox[1])
                near = apart(px[-1], rest[0]) <= 0.5 * size and rest[0].k - px[-1].k <= 2
                if near and s >= (tau if lap >= _DOUBLE_INSIDE else tau_far):
                    dropped += len(both)
                    pieces[x] = px + rest
                    pieces[y] = []
    return [p for p in pieces if p], dropped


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
        # Where two people overlap, the first box after a cut can cover both and look like neither. Set such a
        # box apart, so it does not stop the pieces on either side from being joined to the right person.
        for c in list(chosen):
            if c + 2 < len(seq) and c + 1 not in chosen:
                after = _unit(np.mean([seq[c + 1].emb, seq[c + 2].emb], axis=0)) if seq[c + 2].emb is not None else None
                if after is not None and float(np.dot(seq[c].emb, after)) < tau_split:
                    chosen.append(c + 1)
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
    camera_shift: dict[int, tuple[float, float]] | None = None,
) -> tuple[dict[tuple[int, int], int], dict]:
    """Return ({(frame index, tracker number): final ID}, info). Boxes that are not a person have no entry.

    camera_shift: for each frame, how far the picture has moved since the first one (pixels)."""
    shift = camera_shift or {}

    def ground(o: Obs) -> np.ndarray:
        return _foot(o.bbox) - np.asarray(shift.get(o.k, (0.0, 0.0)), dtype=np.float64)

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
    tau, tau_far, tau_alone, tau_split, weak = (
        _calibrate(frames, tracks, default_tau) if use_appearance else (default_tau, default_tau, default_tau, 0.0, True)
    )
    n_swaps = _undo_swaps(tracks, tau, ground) if (use_appearance and not weak) else 0
    pieces = _split_tracks(tracks, tau_split) if (use_appearance and not weak) else [list(s) for s in tracks.values()]
    n_splits = len(pieces) - len(tracks)
    n_double = 0
    if use_appearance and not weak:
        pieces, n_double = _drop_double_boxes(pieces, tau, tau_far, ground)
    frags = [_Frag(p, {o.k for o in p}) for p in pieces]

    max_gap = max(3, int(round(max_gap_sec * max(fps_eff, 0.5))))
    info_f = []
    for f in frags:
        tail = f.obs[-3:]
        head = f.obs[:3]
        feet = [ground(o) for o in tail]
        if len(tail) >= 2 and tail[-1].k > tail[0].k:
            vel = (feet[-1] - feet[0]) / float(tail[-1].k - tail[0].k)
        else:
            vel = np.zeros(2)
        info_f.append(
            {
                "tail": _mean_emb(tail), "head": _mean_emb(head), "mean": _mean_emb(f.obs),
                "foot_last": feet[-1], "foot_first": ground(f.obs[0]), "vel": vel,
                "h": float(np.mean([max(1.0, o.bbox[3] - o.bbox[1]) for o in tail])),
                "border_end": _touches_border(f.obs[-1].bbox, frame_w, frame_h),
                "border_start": _touches_border(f.obs[0].bbox, frame_w, frame_h),
            }
        )

    cands: list[tuple[float, int, int]] = []
    sims: dict[tuple[int, int], float] = {}  # every pair that is possible in time and place
    far: set[tuple[int, int]] = set()
    for xi, fx in enumerate(frags):
        ix = info_f[xi]
        for yi, fy in enumerate(frags):
            if xi == yi or fy.k_first <= fx.k_last:
                continue
            g = fy.k_first - fx.k_last
            if g > max_gap:
                continue
            iy = info_f[yi]
            # nearest point on the way they were heading: they may have walked on, slowed down or stopped
            walk, back = ix["vel"] * g, iy["foot_first"] - ix["foot_last"]
            part = float(np.clip((back @ walk) / max(float(walk @ walk), 1e-9), 0.0, 1.0))
            d = float(np.linalg.norm(back - part * walk)) / ix["h"]
            gate = min(4.0, 1.0 + 0.5 * (g - 1))
            border_both = ix["border_end"] and iy["border_start"]
            sim = None
            if ix["tail"] is not None and iy["head"] is not None and ix["mean"] is not None and iy["mean"] is not None:
                sim = 0.5 * (float(np.dot(ix["tail"], iy["head"])) + float(np.dot(ix["mean"], iy["mean"])))
            if use_appearance and not weak and sim is not None:
                if not (d <= gate or border_both):
                    continue
                sims[(xi, yi)] = sim
                if g <= 2 and d <= 0.5:
                    need = tau - 0.05  # right where they were a moment ago
                else:
                    need = (tau_far if d <= gate else tau_alone) + min(0.05, 0.005 * (g / max(fps_eff, 0.5)))  # stricter the longer they were gone
                    far.add((xi, yi))
                if sim < need:
                    continue
                # a short gap is surer than a long one: without this term the widening place gate makes a join over a
                # long gap look as good, and it can skip over a piece of the same person in between
                cost = 0.5 * min(d / gate, 1.5) + 0.5 * (1.0 - sim) + 0.1 * min(g / max_gap, 1.0)
            else:
                if g > 2 or d > gate:
                    continue  # no usable appearance: only trust "same place, right away"
                cost = 0.5 * min(d / gate, 1.5) + 0.25
            cands.append((cost, xi, yi))
    # Giving an old ID back must be a clear choice. If someone else fits nearly as well, and was in view at the
    # same time as the first choice (so they are two different people), it is a guess: use a new ID instead.
    def is_guess(xi: int, yi: int) -> bool:
        s = sims[(xi, yi)] - _JOIN_MARGIN
        return any(
            v > s and ((b == yi and a != xi and frags[a].frames & frags[xi].frames)
                       or (a == xi and b != yi and frags[b].frames & frags[yi].frames))
            for (a, b), v in sims.items()
        )

    cands = [c for c in cands if (c[1], c[2]) not in far or not is_guess(c[1], c[2])]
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
    succ_of: dict[int, int] = {}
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
        succ_of[xi] = yi
        n_links += 1

    # A join can jump over a short piece of the same person (x -> z chosen before x -> y and y -> z). That piece
    # would then count as an extra person. Put it back in between when it fits both neighbours.
    n_inserted = 0
    passed = {(xi, yi): cost for cost, xi, yi in cands}
    for yi in sorted(range(len(frags)), key=lambda i: -len(frags[i].obs)):
        if has_pred[yi] or has_succ[yi]:
            continue
        best = None
        for xi, zi in list(succ_of.items()):
            if (xi, yi) in passed and (yi, zi) in passed:
                cost = passed[(xi, yi)] + passed[(yi, zi)]
                if best is None or cost < best[0]:
                    best = (cost, xi, zi)
        if best is None:
            continue
        _c, xi, zi = best
        rx, ry = find(xi), find(yi)
        if rx == ry or chain_frames[rx] & chain_frames[ry]:
            continue
        parent[ry] = rx
        chain_frames[rx] |= chain_frames[ry]
        succ_of[xi] = yi
        succ_of[yi] = zi
        has_pred[yi] = has_succ[yi] = True
        n_inserted += 1

    chains: dict[int, list[Obs]] = {}
    for fi, f in enumerate(frags):
        chains.setdefault(find(fi), []).extend(f.obs)
    n_all = len(chains)
    # a very short clip cannot show that a faint person persists, so nothing is dropped there
    if len(frames) >= 2 * _MIN_FAINT_FRAMES:
        chains = {root: obs for root, obs in chains.items() if _is_person(obs)}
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
        "ids": len(order), "raw_tracks": len(tracks), "splits": n_splits, "swaps": n_swaps, "links": n_links, "inserted": n_inserted, "double_boxes": n_double,
        "not_people": n_all - len(chains), "tau": round(tau, 3), "tau_far": round(tau_far, 3), "appearance_weak": weak,
    }
    return mapping, info
