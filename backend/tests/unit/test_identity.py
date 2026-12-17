"""Final person IDs: no swaps when people cross, old ID back after leaving, numbers in order, no reuse."""
import numpy as np

from app.ai.perception.identity import Obs, resolve_identities

W, H = 1000, 600
RNG = np.random.default_rng(7)
BASE = {p: (lambda v: v / np.linalg.norm(v))(RNG.normal(size=64)) for p in "ABCDEFG"}


def _emb(person):
    v = BASE[person] + RNG.normal(scale=0.03, size=64)
    return (v / np.linalg.norm(v)).astype(np.float32)


def _box(foot_x, foot_y=450.0, h=120.0, w=50.0):
    return (foot_x - w / 2, foot_y - h, foot_x + w / 2, foot_y)


def _run(script):
    """script: {frame: [(tracker_tid, person, foot_x)]} -> (mapping, truth, info)."""
    frames, truth = [], {}
    for k in sorted(script):
        row = []
        for tid, person, fx in script[k]:
            row.append(Obs(k, tid, _box(fx), _emb(person)))
            truth[(k, tid)] = person
        frames.append(row)
    mapping, info = resolve_identities(frames, fps_eff=2.0, frame_w=W, frame_h=H)
    return mapping, truth, info


def _ids_by_person(mapping, truth):
    out = {}
    for key, pid in mapping.items():
        out.setdefault(truth[key], set()).add(pid)
    return out


def test_crossing_people_keep_their_ids_even_if_the_tracker_swaps():
    script = {}
    for k in range(12):
        a_x, b_x = 150 + 60 * k, 810 - 60 * k  # A walks right, B walks left, they cross near k=5
        t_a, t_b = (1, 2) if k < 6 else (2, 1)  # the tracker swaps the two numbers at the crossing
        script[k] = [(t_a, "A", a_x), (t_b, "B", b_x), (3, "C", 500)]
    mapping, truth, _ = _run(script)
    by_person = _ids_by_person(mapping, truth)
    assert all(len(ids) == 1 for ids in by_person.values()), by_person
    assert len({next(iter(v)) for v in by_person.values()}) == 3


def test_person_who_leaves_and_comes_back_gets_the_old_id():
    script = {}
    for k in range(30):
        row = [(2, "B", 300), (3, "C", 600)]
        if k < 10:
            row.append((1, "A", 880 + 10 * k))  # A walks off the right edge
        elif k >= 16:
            row.append((7, "A", 20 + 10 * (k - 16)))  # comes back in from the left, new tracker number
        script[k] = row
    mapping, truth, info = _run(script)
    by_person = _ids_by_person(mapping, truth)
    assert len(by_person["A"]) == 1, by_person
    assert info["ids"] == 3


def test_ids_follow_first_appearance_and_are_never_reused():
    script = {}
    for k in range(40):
        row = [(1, "B", 300)]
        if k >= 0:
            row.append((2, "C", 100))
        if 5 <= k < 15:
            row.append((3, "D", 700))  # D appears third, leaves at k=15
        if k >= 25:
            row.append((9, "E", 800))  # E arrives after D left: must get 4, not D's number
        script[k] = row
    mapping, truth, _ = _run(script)
    by_person = _ids_by_person(mapping, truth)
    assert by_person["C"] == {1} and by_person["B"] == {2}  # same frame: left to right
    assert by_person["D"] == {3}
    assert by_person["E"] == {4}


def test_nobody_shares_an_id_in_one_frame():
    script = {}
    for k in range(20):
        script[k] = [(1, "A", 100 + 5 * k), (2, "B", 140 + 5 * k), (3, "C", 180 + 5 * k), (4, "D", 700)]
    mapping, _truth, _ = _run(script)
    by_frame = {}
    for (k, _tid), pid in mapping.items():
        by_frame.setdefault(k, []).append(pid)
    assert all(len(v) == len(set(v)) for v in by_frame.values())


def test_works_without_any_fingerprints():
    frames = [[Obs(k, 1, _box(300 + 10 * k), None), Obs(k, 2, _box(700), None)] for k in range(8)]
    mapping, info = resolve_identities(frames, fps_eff=2.0, frame_w=W, frame_h=H, use_appearance=False)
    assert info["ids"] == 2 and mapping[(0, 1)] == 1 and mapping[(0, 2)] == 2
