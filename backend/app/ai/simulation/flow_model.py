"""People-conserving crowd flow for the what-if.

Every person is counted: in each minute they leave through an open exit, wait in a queue,
or walk to a neighbouring zone. Exit capacity comes from the gate width (published door flow),
and walking speed follows the Weidmann speed-density curve.
"""
from __future__ import annotations

import math
from dataclasses import dataclass

PERSONS_PER_S_PER_M = 1.3    # published door flow: people per second per metre of width
DEFAULT_GATE_WIDTH_M = 2.0   # assumed when a gate width has not been entered (lowers confidence)
DOOR_CAPACITY = PERSONS_PER_S_PER_M * 60.0 * DEFAULT_GATE_WIDTH_M  # people/min through a default gate
V0, RHO_MAX = 1.34, 5.4      # Weidmann: free walking speed (m/s) and jam density (people/m2)
LEAVE_RATE = 0.03            # share of a zone that heads for the exits each minute (normal flow)
WALK_RATE = 0.10             # share of stuck people who can walk to a neighbour each minute
ARRIVAL_RATE = 0.02          # share of an entry zone's crowd that arrives each minute
SAFE_DENSITY = 4.0           # people/m2 neighbours accept before they refuse more
TREND_FADE = 0.8             # a learned trend fades by this factor each minute (momentum does not last)


def gate_capacity(width_m: float | None) -> float:
    """People per minute through one gate of this width (default width when unknown)."""
    w = width_m if width_m and width_m > 0 else DEFAULT_GATE_WIDTH_M
    return PERSONS_PER_S_PER_M * 60.0 * w


def walk_factor(density: float) -> float:
    """Walking speed relative to free speed at this density (Weidmann 1993)."""
    d = max(density, 0.05)
    return max(0.05, min(1.0, 1.0 - math.exp(-1.913 * (1.0 / d - 1.0 / RHO_MAX))))


@dataclass
class ZoneSim:
    code: str
    area: float
    people: float
    exits: list[str]
    adjacent: list[str]
    queue: float = 0.0


def simulate(
    zones: dict[str, ZoneSim],
    closed: set[str],
    minutes: int,
    rain_mm: float = 0.0,
    vip_zone: str | None = None,
    vip_extra: float = 0.28,
    ingress: set[str] | None = None,
    hold: bool = False,
    capacity: dict[str, float] | None = None,
    cap_scale: float = 1.0,
    leave_scale: float = 1.0,
    trend: dict[str, float] | None = None,
    history: list | None = None,
):
    """Run the flow for ``minutes``. ``capacity`` maps exit name to people/min (default gate if missing).
    ``trend`` maps a zone to the learned change per minute (e.g. 0.03 = 3% more people arriving, fading each
    minute). ``history`` (a list) receives the people in every zone after each minute."""
    capacity = capacity or {}
    speed = max(0.45, 1.0 - 0.035 * rain_mm)  # rain slows walking, so doors move fewer people
    z = {k: ZoneSim(v.code, v.area, v.people, list(v.exits), list(v.adjacent), v.queue) for k, v in zones.items()}
    if vip_zone and vip_zone in z:
        z[vip_zone].people *= 1.0 + vip_extra  # VIP crowd arrives (extra people, counted)
    ingress = ingress or set()
    peak_q = {k: 0.0 for k in z}
    trapped = {k: 0.0 for k in z}
    trend = trend or {}
    for step in range(max(1, int(minutes))):
        move = {k: 0.0 for k in z}
        for k, g in trend.items():
            if k in z and g:
                z[k].people = max(0.0, z[k].people * (1.0 + g * (TREND_FADE ** step)))
        if not hold:
            for k in ingress:
                if k in z:
                    z[k].people += z[k].people * ARRIVAL_RATE  # people keep arriving at entry zones
        for k, s in z.items():
            open_ex = [e for e in s.exits if e not in closed]
            flow = LEAVE_RATE * leave_scale * walk_factor(s.people / max(s.area, 1.0))
            want = s.people * flow + s.queue
            if open_ex:
                cap = sum(capacity.get(e, DOOR_CAPACITY) for e in open_ex) * cap_scale * speed
                served = min(want, cap)
                s.people -= min(s.people, served)
                s.queue = max(0.0, want - served)
                trapped[k] = 0.0
            else:  # no way out: people walk to neighbours instead
                s.queue = want
                go = min(s.people, s.people * WALK_RATE * speed * walk_factor(s.people / max(s.area, 1.0)))
                nb = [a for a in s.adjacent if a in z]
                room = {a: max(0.0, SAFE_DENSITY * z[a].area - z[a].people) for a in nb}
                tot = sum(room.values())
                moved = min(go, tot)
                if tot > 0:
                    for a in nb:
                        move[a] += moved * room[a] / tot
                s.people -= moved
                trapped[k] = s.queue
            peak_q[k] = max(peak_q[k], s.queue)
        for k, v in move.items():
            z[k].people += v
        if history is not None:
            history.append({k: v.people for k, v in z.items()})
    return z, peak_q, trapped
