"""Facts for the after-action report, taken only from saved analysis runs.

Nothing here is invented: every number comes from a stored detection run, the live twin or its alerts.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

BATCH_WINDOW_SEC = 30 * 60  # runs within 30 minutes of the newest run count as one analysis session
CHART_POINTS = 60
ELEVATED = 40.0

BAND_WORD = {"green": "Low", "yellow": "Elevated", "orange": "High", "red": "Critical"}
GUIDANCE = [
    "Open secondary exits before a zone is forecast to reach High.",
    "Add marshals where opposing flow is high.",
    "Log accept and dismiss decisions so the next report can include them.",
]


def band_of(score: float) -> str:
    return "red" if score >= 80 else "orange" if score >= 60 else "yellow" if score >= 40 else "green"


def _fmt_time(sec: float) -> str:
    s = max(0, int(round(sec)))
    return f"{s // 60}:{s % 60:02d}"


def _headline(peak: float | None, has_clips: bool) -> str:
    if not has_clips or peak is None:
        return "No analysis yet."
    if peak >= 80:
        return "Critical risk."
    if peak >= 60:
        return "High risk."
    if peak >= 40:
        return "Elevated risk."
    return "A calm run."


def _downsample(points: list[tuple[float, int]], n: int = CHART_POINTS) -> list[tuple[float, int]]:
    if len(points) <= n:
        return points
    step = len(points) / n
    picked = [points[int(i * step)] for i in range(n)]
    top = max(points, key=lambda p: p[1])  # never lose the busiest moment
    if top not in picked:
        picked.append(top)
        picked.sort(key=lambda p: p[0])
    return picked


def facts_from_runs(
    runs: list[dict[str, Any]],
    *,
    venue_name: str,
    all_zone_codes: list[str],
    alerts: list[dict[str, Any]] | None = None,
    decisions: list[str] | None = None,
    batch_items: list[dict[str, Any]] | None = None,
    twin_risk: dict[str, dict[str, Any]] | None = None,
    now: float | None = None,
) -> dict[str, Any]:
    """``runs``: detection runs. Each has name, created_at (epoch), summary (dict) and timeline (list).

    ``batch_items``: clips tagged to a zone on the upload page (name, created_at, zone, count, density,
    processed_frames, mean_speed, opposing_flow). They have no per-frame timeline or unique-ID count.
    ``twin_risk``: latest risk per zone code from the live twin ({"dcrs": .., "density": ..}).
    """
    now = now or datetime.now(timezone.utc).timestamp()
    twin_risk = twin_risk or {}
    runs = list(runs)
    scored_zones: set[str] = set()
    for b in sorted(batch_items or [], key=lambda b: b["created_at"], reverse=True):
        z = b.get("zone")
        # the twin only holds the latest risk of a zone, so only the newest clip of a zone can be given it
        tr = (twin_risk.get(z) or {}) if z not in scored_zones else {}
        scored_zones.add(z)
        card = {"density": b.get("density"), "mean_speed": b.get("mean_speed"), "opposing_flow": b.get("opposing_flow")}
        if tr.get("dcrs") is not None:
            card["dcrs"] = tr["dcrs"]
        runs.append({
            "name": b["name"], "created_at": b["created_at"], "timeline": [],
            "summary": {"duration_sec": None, "frames_processed": b.get("processed_frames") or 0,
                        "max_count": b.get("count") or 0, "unique_tracks": None,
                        "zone_summary": {z: {}}, "risk_by_zone": {z: card} if tr.get("dcrs") is not None else {}},
        })
    runs = sorted(runs, key=lambda r: r["created_at"], reverse=True)
    if runs:
        newest = runs[0]["created_at"]
        runs = [r for r in runs if newest - r["created_at"] <= BATCH_WINDOW_SEC]
    seen: set[str] = set()
    session: list[dict[str, Any]] = []
    for r in runs:  # keep the latest run of each clip
        if r["name"] in seen:
            continue
        seen.add(r["name"])
        session.append(r)

    clips: list[dict[str, Any]] = []
    zone_best: dict[str, dict[str, Any]] = {}
    for r in session:
        s = r.get("summary") or {}
        zones = sorted((s.get("zone_summary") or {}).keys())
        risk = s.get("risk_by_zone") or {}
        own = [(z, risk.get(z) or {}) for z in zones if risk.get(z)]
        clip_peak = max(own, key=lambda zr: float(zr[1].get("dcrs") or 0.0)) if own else None
        peak_val = float(clip_peak[1].get("dcrs") or 0.0) if clip_peak else None
        peak_zone = clip_peak[0] if clip_peak else (zones[0] if zones else None)
        tl = r.get("timeline") or []
        series = [(float(p.get("time_sec") or 0.0), int(p.get("count") or 0)) for p in tl if isinstance(p, dict)]
        busiest = max(series, key=lambda p: p[1]) if series else None
        clips.append(
            {
                "name": r["name"],
                "zones": zones,
                "duration_sec": round(float(s["duration_sec"]), 1) if s.get("duration_sec") else None,
                "frames": int(s.get("frames_processed") or 0),
                "max_count": int(s.get("max_count") or 0),
                "unique_tracks": int(s["unique_tracks"]) if s.get("unique_tracks") is not None else None,
                "busiest_time": _fmt_time(busiest[0]) if busiest else None,
                "peak_risk": round(peak_val, 1) if peak_val is not None else None,
                "peak_zone": peak_zone,
                "peak_band": band_of(peak_val) if peak_val is not None else None,
                "_series": series,
            }
        )
        for z, card in own:  # newest clip for a zone wins
            if z not in zone_best:
                zone_best[z] = {
                    "zone": z,
                    "dcrs": round(float(card.get("dcrs") or 0.0), 1),
                    "band": band_of(float(card.get("dcrs") or 0.0)),
                    "density": card.get("density"),
                    "mean_speed": card.get("mean_speed"),
                    "opposing_flow": card.get("opposing_flow"),
                    "clip": r["name"],
                }

    scored = [c for c in clips if c["peak_risk"] is not None]
    peak_clip = max(scored, key=lambda c: c["peak_risk"]) if scored else None
    peak = peak_clip["peak_risk"] if peak_clip else None
    with_series = [c for c in clips if c["_series"]]
    chart_src = max(with_series, key=lambda c: c["max_count"]) if with_series else None
    chart = None
    if chart_src and chart_src["_series"]:
        pts = _downsample(chart_src["_series"])
        top = max(chart_src["_series"], key=lambda p: p[1])
        chart = {
            "clip": chart_src["name"],
            "points": [{"t": round(t, 1), "count": c} for t, c in pts],
            "busiest": {"count": top[1], "time": _fmt_time(top[0]), "t": round(top[0], 1)},
            "length": _fmt_time(chart_src["_series"][-1][0]),
        }
    for c in clips:
        c.pop("_series", None)

    zones = sorted(zone_best.values(), key=lambda z: z["zone"])
    hotspots = [z["zone"] for z in sorted(zones, key=lambda z: -z["dcrs"]) if z["dcrs"] >= ELEVATED]
    not_analysed = [z for z in all_zone_codes if z not in zone_best]

    events: list[dict[str, str]] = []
    for a in sorted(alerts or [], key=lambda a: a.get("created_at") or 0):
        ts = a.get("created_at")
        t = datetime.fromtimestamp(ts, tz=timezone.utc).strftime("%H:%M:%S") if isinstance(ts, (int, float)) else ""
        band = (a.get("band") or "").upper()
        events.append({"time": t, "text": f"Zone {a.get('zone_code')} {band} alert (risk {float(a.get('dcrs') or 0):.1f})"})
    for d in decisions or []:
        events.append({"time": "", "text": d})

    n = len(clips)
    if not n:
        summary = "No video has been analysed yet, so there is nothing to report."
    elif peak_clip is None:
        summary = f"{n} clip{'s' if n != 1 else ''} analysed, but no risk score was recorded for them yet."
    else:
        word = BAND_WORD.get(band_of(peak or 0.0), "Low")
        summary = (
            f"{n} clip{'s' if n != 1 else ''} analysed. The highest risk was {peak:.1f} in zone {peak_clip['peak_zone']} ({word})."
        )
        summary += (
            f" {len(hotspots)} zone{'s' if len(hotspots) != 1 else ''} reached Elevated or above: {', '.join(hotspots)}."
            if hotspots
            else " No zone reached Elevated, so there are no hotspots."
        )

    return {
        "venue": venue_name,
        "generated_at": now,
        "headline": _headline(peak, bool(n)),
        "summary": summary,
        "peak": {"risk": peak, "zone": peak_clip["peak_zone"] if peak_clip else None,
                 "band": band_of(peak) if peak is not None else None,
                 "band_word": BAND_WORD.get(band_of(peak), "Low") if peak is not None else None},
        "totals": {
            "clips": n,
            "most_people": max((c["max_count"] for c in clips), default=0),
            "unique_people": (sum(c["unique_tracks"] for c in clips if c["unique_tracks"] is not None)
                              if any(c["unique_tracks"] is not None for c in clips) else None),
            "events": len(events),
        },
        "clips": clips,
        "zones": zones,
        "zones_not_analysed": not_analysed,
        "hotspots": hotspots,
        "chart": chart,
        "events": events,
        "guidance": GUIDANCE,
    }


def facts_to_markdown(f: dict[str, Any]) -> str:
    ts = datetime.fromtimestamp(f["generated_at"], tz=timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    out = [f"# After-action report: {f['venue']}", "", f"Generated {ts}. Written from saved analysis results.", "",
           "## 1. Summary (measured)", f["summary"], ""]
    if f["clips"]:
        out += ["## 2. Clips analysed (measured)", "",
                "| Clip | Zone | Length | Most people at once | Unique people | Highest risk |", "|---|---|---|---|---|---|"]
        for c in f["clips"]:
            at = f" at {c['busiest_time']}" if c["busiest_time"] else ""
            length = f"{c['duration_sec']:.0f} s" if c["duration_sec"] else "n/a"
            uniq = c["unique_tracks"] if c["unique_tracks"] is not None else "n/a"
            risk = f"{c['peak_risk']:.1f}, {BAND_WORD[c['peak_band']]}" if c["peak_risk"] is not None else "n/a"
            out.append(f"| {c['name']} | {', '.join(c['zones']) or 'n/a'} | {length} | {c['max_count']}{at} | {uniq} | {risk} |")
        out.append("")
    if f["zones"]:
        out += ["## 3. Risk readings (measured)", "", "| Zone | Risk | Density | Opposing flow | Average speed |", "|---|---|---|---|---|"]
        for z in f["zones"]:
            d = f"{float(z['density']):.2f} people/m²" if z["density"] is not None else "n/a"
            o = f"{float(z['opposing_flow']):.2f}" if z["opposing_flow"] is not None else "n/a"
            s = f"{float(z['mean_speed']):.2f} m/s" if z["mean_speed"] is not None else "n/a"
            out.append(f"| {z['zone']} | {z['dcrs']:.1f}, {BAND_WORD[z['band']]} | {d} | {o} | {s} |")
        if f["zones_not_analysed"]:
            out.append(f"\nNot analysed in this run: zone {', '.join(f['zones_not_analysed'])}.")
        out.append("")
    out += ["## 4. Events (measured)"]
    out += [f"- {(e['time'] + ' ') if e['time'] else ''}{e['text']}" for e in f["events"]] or [
        "No alerts were raised and no decisions were recorded."]
    out += ["", "## 5. Hotspots (measured)",
            ("Zone " + ", ".join(f["hotspots"]) + " reached Elevated (40) or above.") if f["hotspots"]
            else "None. A zone is a hotspot only if it reached Elevated (40) or above.", "",
            "## 6. Standard guidance (not from this run)"]
    out += [f"- {g}" for g in f["guidance"]]
    return "\n".join(out) + "\n"
