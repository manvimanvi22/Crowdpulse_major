"""Plain-language reasons for what-if results.

Every sentence is built from numbers the simulator itself used: what the scenario did to each zone
(``effects``) and how much each part of the DCRS score moved (the score is a sum of weighted parts, so
the change in each part says exactly what pushed the risk up). Nothing here changes a score.
"""

from __future__ import annotations

from typing import Any

BAND_LABEL = {"green": "Low", "yellow": "Elevated", "orange": "High", "red": "Critical"}

# which family each part of the score belongs to
FAMILY = {
    "density_norm": "crowd", "group_cohesion": "crowd", "forecast_surge": "crowd",
    "exit_pressure": "exits", "emergency_flag": "exits",
    "speed_drop": "movement", "opposing_flow": "movement", "abnormal_motion": "movement",
    "weather_factor": "weather", "time_prior": "background", "historical_hotspot": "background",
}
FAMILY_LABEL = {
    "crowd": "the size of the crowd",
    "exits": "the exits",
    "movement": "how people are moving",
    "weather": "the weather",
    "background": "event timing and past hotspots",
}
SAFE_DENSITY = 4.0  # people per m2 that the score treats as the safe limit
BASELINE_SPEED = 1.2


def _crowd_word(density: float) -> str:
    if density < 1.0:
        return "quiet"
    if density < 2.0:
        return "not very crowded"
    if density < 3.0:
        return "fairly busy"
    return "crowded"


def _cause_lines(code: str, effects: list[dict]) -> list[str]:
    lines: list[str] = []
    for e in effects:
        kind = e["kind"]
        if kind == "exit_closed":
            lost = ", ".join(e["lost"])
            if e["remaining"] == 0:
                if e["total"] == 1:
                    lines.append(f"{lost} is the only exit of zone {code}, so nobody in zone {code} can leave.")
                else:
                    lines.append(f"Zone {code} loses all its exits ({lost}), so nobody in it can leave.")
            else:
                lines.append(
                    f"{lost} is closed. Zone {code} loses {len(e['lost'])} of its {e['total']} exits, "
                    f"so people have fewer ways out."
                )
        elif kind == "spillover":
            names = [f"zone {c}" for c in e["from"]]
            near = names[0] if len(names) == 1 else ", ".join(names[:-1]) + " and " + names[-1]
            lines.append(
                f"{near[0].upper() + near[1:]} next door lost an exit, so some of the people there walk into zone {code} "
                f"and add to the queues at its exits."
            )
        elif kind == "rain":
            lines.append(f"Rain at {e['mm']:.0f} mm/h slows walking by about {e['speed_cut_pct']:.0f}%.")
        elif kind == "vip":
            lines.append("The VIP arrival brings about 28% more people into this zone, in tighter groups.")
        elif kind == "hold":
            lines.append("Holding new entries stops new people arriving, so this zone fills more slowly.")
    return lines


def _driver_line(feature: str, bm, am, bf: dict, af: dict, area: float, horizon: int) -> tuple[str, str]:
    """(short label, one sentence with the real numbers) for one part of the score."""
    people = round(am.density * area)
    if feature == "density_norm":
        return "Crowd size", (
            f"{people} people in the zone, {am.density:.1f} per m² ({am.density / SAFE_DENSITY:.0%} of the safe level)."
        )
    if feature == "speed_drop":
        return "Slower walking", f"People walk at {am.mean_speed:.2f} m/s instead of {bm.mean_speed:.2f} m/s, and in a crowd that slows everyone."
    if feature == "opposing_flow":
        return "Opposing movement", f"People are moving in opposite directions ({am.opposing_flow:.0%} of the movement)."
    if feature == "group_cohesion":
        return "Tight groups", f"People are packed in tight groups ({am.group_cohesion:.0%})."
    if feature == "abnormal_motion":
        return "Unusual movement", f"Movement is unusual or turbulent ({am.abnormal_motion:.0%})."
    if feature == "exit_pressure":
        if abs(am.exit_pressure - bm.exit_pressure) >= 0.05:
            return "Exit pressure", f"Exit pressure rose from {bm.exit_pressure:.2f} to {am.exit_pressure:.2f} (people queueing to get out)."
        return "Exit pressure", f"Exit pressure is {am.exit_pressure:.2f} (people queueing to get out)."
    if feature == "emergency_flag":
        return "Emergency rule", "The last exit is closed, and the system treats that as an emergency whatever the crowd size."
    if feature == "forecast_surge":
        extra = am.forecast_surge * area
        return "More people coming", f"About {extra:.0f} more people ({am.forecast_surge:.2f} per m²) are expected within {horizon} min."
    if feature == "weather_factor":
        if am.weather_factor >= 0.99:
            return "Weather", "The rain is heavy enough to reach the largest weather effect the model uses."
        return "Weather", f"The rain gives {am.weather_factor:.0%} of the largest weather effect the model uses."
    if feature == "time_prior":
        return "Event timing", "This phase of the event is usually busy."
    if feature == "historical_hotspot":
        return "Past hotspot", "This zone has been a hotspot before."
    return feature, ""


def build_explanations(
    *,
    zones: list[dict[str, Any]],
    horizon: int,
) -> list[dict[str, Any]]:
    """``zones``: one dict per zone with code, area, effects, before/after metrics, features,
    contributions and dcrs. Returns the zones that moved or are at Elevated or above, worst first."""
    out: list[dict[str, Any]] = []
    for z in zones:
        before, after = z["dcrs_before"], z["dcrs_after"]
        changed = abs(after - before) >= 1.0
        if not changed and after < 40:
            continue
        cb, ca = z["contribs_before"], z["contribs_after"]
        deltas = {k: ca[k] - cb.get(k, 0.0) for k in ca}
        if changed and after > before:
            ranked = sorted(((d, k) for k, d in deltas.items() if d >= 0.05), reverse=True)
            basis = "rise"
        elif changed:
            ranked = sorted(((-d, k) for k, d in deltas.items() if d <= -0.05), reverse=True)
            basis = "fall"
        else:
            ranked = sorted(((v, k) for k, v in ca.items() if v >= 0.05), reverse=True)
            basis = "level"
        total = sum(v for v, _ in ranked) or 1.0
        drivers = []
        for v, k in ranked[:3]:
            label, detail = _driver_line(k, z["m_before"], z["m_after"], z["feats_before"], z["feats_after"], z["area"], horizon)
            drivers.append({"label": label, "detail": detail, "share": round(v / total, 2), "feature": k})

        fam_share: dict[str, float] = {}
        for v, k in ranked:
            fam_share[FAMILY.get(k, "background")] = fam_share.get(FAMILY.get(k, "background"), 0.0) + v / total
        top_family = max(fam_share, key=fam_share.get) if fam_share else None

        density = z["m_after"].density
        people = round(density * z["area"])
        sentence = ""
        surge_share = sum(v for v, k in ranked if k == "forecast_surge") / total if ranked and total else 0.0
        if surge_share >= 0.5:
            what = {"rise": "the rise", "fall": "the drop", "level": "the score"}[basis]
            sentence = (f"Most of {what} comes from extra people arriving, "
                        f"because people from neighbouring zones or new arrivals are heading here.")
        elif top_family and fam_share[top_family] >= 0.5:
            what = {"rise": "the rise", "fall": "the drop", "level": "the score"}[basis]
            sentence = f"Most of {what} comes from {FAMILY_LABEL[top_family]}."
            if top_family == "exits" and density < 2.0:
                has_closed = any(e["kind"] == "exit_closed" for e in z["effects"])
                reason = (
                    "the lack of ways out" if has_closed
                    else "extra queueing at the exits as people arrive from the next zone"
                )
                sentence += (
                    f" Zone {z['code']} is {_crowd_word(density)} ({density:.1f} people per m², about {people} people), "
                    f"so the risk comes from {reason}, not from crowding."
                )
            elif top_family == "crowd" and density >= 2.0:
                sentence += f" Zone {z['code']} is {_crowd_word(density)}: {people} people, {density:.1f} per m²."
        elif fam_share:
            sentence = "The change comes from several things together, listed below."

        band = z["band_after"]
        if basis == "level":
            headline = f"Zone {z['code']}: {after:.1f} ({BAND_LABEL.get(band, band)})"
        else:
            headline = f"Zone {z['code']}: {before:.1f} → {after:.1f} ({BAND_LABEL.get(band, band)})"
        causes = _cause_lines(z["code"], z["effects"])
        out.append(
            {
                "zone_code": z["code"],
                "before": round(before, 1),
                "after": round(after, 1),
                "band": band,
                "headline": headline,
                "causes": causes,
                "summary": sentence,
                "drivers": drivers,
                "people": people,
                "density": round(density, 2),
            }
        )
    out.sort(key=lambda r: r["after"], reverse=True)
    return out


def build_assumptions(scenario, known_widths: bool = False, learning: dict | None = None) -> list[str]:
    learning = learning or {}
    if learning.get("active"):
        first = (
            f"The crowd flow is an estimate from the latest camera readings. The people trend comes from a small model "
            f"learned from {learning.get('clips')} analysed clips: on clips it had not seen, its average error was "
            f"{learning.get('error_model')} against {learning.get('error_baseline')} for assuming no change. "
            "It has not been checked against real venue footage or real events."
        )
    else:
        first = (
            "This is a crowd-flow estimate from the latest camera readings. The people trend is not learned yet"
            + (f" ({learning.get('reason')})" if learning.get("reason") else "")
            + ", and nothing has been checked against real events."
        )
    notes = [
        first,
        "One stretch of a clip is treated as one minute of the venue. This is an assumption, and the trend fades by about 20% each minute.",
        "Every person is counted: in each minute they leave through an open exit, wait in a queue, or walk to a neighbouring zone.",
        "Exit capacity comes from gate width (about 1.3 people per second per metre) and walking speed follows a published speed-density curve. 3% of a zone heads for the exits every minute, which is an assumption.",
        (
            "Gate widths are entered for every exit."
            if known_widths
            else "Some gate widths are not entered, so a 2 m gate is assumed for them. Enter the real widths to narrow the range."
        ),
        "The likely range shows how the result moves if exit capacity is off by 15% to 30% and the share heading for exits is off by 30% to 40%.",
        "Exit pressure from the camera is estimated from crowd density and movement. The event-phase and hotspot values are presets, not measurements.",
    ]
    if scenario.close_exits:
        notes.append(
            "A closed exit sends its people to the other exits of the zone. If other exits can carry them, little changes. "
            "A queue builds only when the remaining exits are too small, and a zone with no exit left sends people to neighbours that have room."
        )
    if scenario.rainfall_mm_h > 0:
        notes.append("Rain slows walking by 3.5% per mm/h (at most 55%), which also lowers how many people get through an exit, and adds a weather effect that reaches its maximum at 20 mm/h.")
    if scenario.vip_zone:
        notes.append("A VIP arrival adds 28% more people and tighter groups in that zone.")
    if scenario.hold_ingress:
        notes.append("Holding entries stops the 2% per minute of new arrivals in entry zones.")
    notes.append("The look-ahead time changes the result: queues grow minute by minute, so a longer look-ahead shows more build-up.")
    return notes
