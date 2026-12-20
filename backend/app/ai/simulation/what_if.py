"""What-if simulation engine on live twin state (Day 15)."""

from __future__ import annotations

import time
from copy import deepcopy
from uuid import uuid4

from app.ai.decision.cdse import CognitiveDecisionSupportEngine
from app.ai.forecasting.zone_forecaster import ZoneGraphForecaster, ZoneNodeState
from app.ai.risk.dcrs import DCRSEngine
from app.ai.simulation.flow_model import DOOR_CAPACITY, ZoneSim, gate_capacity, simulate
from app.ai.simulation.explain import build_assumptions, build_explanations
from app.ai.xai.attributor import ExplainableRiskAttributor
from app.domain.entities.crowd import (
    SimulationResult,
    SimulationScenario,
    ZoneMetrics,
)


class WhatIfSimulator:
    """Perturbs twin state and re-forecasts congestion / risk.

    Closing an exit only stresses zones that use that exit (plus light adjacent spillover),
    so predicted peak DCRS rises relative to the live baseline.
    """

    def __init__(
        self,
        forecaster: ZoneGraphForecaster,
        risk_engine: DCRSEngine | None = None,
        cdse: CognitiveDecisionSupportEngine | None = None,
        gate_widths: dict[str, float] | None = None,
        trends: dict[str, float] | None = None,
        learning: dict | None = None,
    ):
        self.forecaster = forecaster
        self.risk_engine = risk_engine or DCRSEngine()
        self.cdse = cdse or CognitiveDecisionSupportEngine()
        self.xai = ExplainableRiskAttributor()
        self.gate_widths = {k: float(v) for k, v in (gate_widths or {}).items() if v}
        self.cap_scale = 1.0
        self.leave_scale = 1.0
        self.trends = {k: float(v) for k, v in (trends or {}).items() if v}  # learned change per minute, by zone code
        self.learning = learning or {}

    def _peak_from_metrics(
        self,
        metrics: dict[str, ZoneMetrics],
        zone_meta: dict[str, dict],
        *,
        horizon_minutes: int,
    ) -> float:
        states = {
            zid: ZoneNodeState(
                zone_id=zid,
                density=m.density,
                mean_speed=m.mean_speed,
                outflow=max(0.1, m.mean_speed * (1.0 - min(m.exit_pressure, 1.0))),
                inflow=0.2 + 0.1 * m.time_prior,
            )
            for zid, m in metrics.items()
        }
        forecasts = self.forecaster.forecast(states, [horizon_minutes])
        peak = 0.0
        for zid, m in metrics.items():
            fut = forecasts[zid][horizon_minutes]
            tmp = deepcopy(m)
            tmp.forecast_surge = self.forecaster.surge_feature(tmp.density, fut)
            risk, _, _ = self.risk_engine.evaluate(tmp, horizon_minutes=horizon_minutes)
            peak = max(peak, risk.dcrs)
        return peak

    def _zone_scores(
        self, metrics: dict[str, ZoneMetrics], zone_meta: dict[str, dict], horizon: int
    ) -> dict[str, tuple[float, str]]:
        """Risk of every zone after ``horizon`` minutes, keyed by zone code."""
        states = {
            zid: ZoneNodeState(
                zone_id=zid,
                density=m.density,
                mean_speed=m.mean_speed,
                outflow=max(0.1, m.mean_speed * (1.0 - min(m.exit_pressure, 1.0))),
                inflow=0.2 + 0.1 * m.time_prior,
            )
            for zid, m in metrics.items()
        }
        forecasts = self.forecaster.forecast(states, [horizon])
        out = {}
        for zid, m in metrics.items():
            tmp = deepcopy(m)
            tmp.forecast_surge = self.forecaster.surge_feature(tmp.density, forecasts[zid][horizon])
            risk, _, _ = self.risk_engine.evaluate(tmp, horizon_minutes=horizon)
            out[zone_meta[zid]["code"]] = (round(risk.dcrs, 2), risk.band.value)
        return out

    def _zone_detail(self, metrics: dict[str, ZoneMetrics], horizon: int) -> dict:
        """For every zone: the metrics, score parts, weighted contributions and DCRS (used to explain)."""
        states = {
            zid: ZoneNodeState(
                zone_id=zid,
                density=m.density,
                mean_speed=m.mean_speed,
                outflow=max(0.1, m.mean_speed * (1.0 - min(m.exit_pressure, 1.0))),
                inflow=0.2 + 0.1 * m.time_prior,
            )
            for zid, m in metrics.items()
        }
        forecasts = self.forecaster.forecast(states, [horizon])
        out = {}
        for zid, m in metrics.items():
            tmp = deepcopy(m)
            tmp.forecast_surge = self.forecaster.surge_feature(tmp.density, forecasts[zid][horizon])
            risk, feats, contribs = self.risk_engine.evaluate(tmp, horizon_minutes=horizon)
            out[zid] = (tmp, feats, contribs, risk.dcrs)
        return out

    def _response_options(
        self,
        scenario: SimulationScenario,
        base_metrics: dict[str, ZoneMetrics],
        zone_meta: dict[str, dict],
        worst: str,
    ) -> list[dict]:
        """Re-run the scenario with each response applied, so every suggestion has a tested result."""
        code_to_id = {meta["code"]: zid for zid, meta in zone_meta.items()}
        src = code_to_id[worst]
        near = [code_to_id[c] for c in zone_meta[src].get("adjacent") or [] if c in code_to_id and code_to_id[c] in base_metrics]
        dst = min(near, key=lambda z: base_metrics[z].density) if near else None
        closed = ", ".join(scenario.close_exits or [])

        responses = []
        if not scenario.hold_ingress:
            responses.append(("Hold new entries", {"hold"}))
        if closed:
            responses.append((f"Open a backup exit in place of {closed}", {"backup"}))
        if dst:
            responses.append((f"Move 1 in 4 people from zone {worst} to zone {zone_meta[dst]['code']}", {"move"}))
        if len(responses) > 1:
            responses.append(("Do all of these together", set().union(*(r[1] for r in responses))))

        options = []
        for title, steps in responses:
            change = {}
            if "hold" in steps:
                change["hold_ingress"] = True
            if "backup" in steps:
                change["close_exits"] = []
            meta = {z: deepcopy(v) for z, v in zone_meta.items()}
            metrics = self._apply_scenario(scenario.model_copy(update=change), base_metrics, meta)
            if "move" in steps:
                area_src = float(meta[src].get("area_m2") or 1.0)
                area_dst = float(meta[dst].get("area_m2") or 1.0)
                moved = 0.25 * metrics[src].density * area_src
                metrics[src].density -= moved / area_src
                metrics[dst].density += moved / area_dst
            scores = self._zone_scores(metrics, meta, scenario.horizon_minutes)
            zone, (score, band) = max(scores.items(), key=lambda kv: kv[1][0])
            options.append({"title": title, "peak": score, "band": band, "zone": zone})
        return sorted(options, key=lambda o: o["peak"])

    def _apply_scenario(
        self,
        scenario: SimulationScenario,
        base_metrics: dict[str, ZoneMetrics],
        zone_meta: dict[str, dict],
        effects: dict[str, list[dict]] | None = None,
    ) -> dict[str, ZoneMetrics]:
        """Apply the scenario. If ``effects`` is given, it is filled with what was done to each zone
        (only used to explain the result; it never changes a number)."""
        metrics = {k: deepcopy(v) for k, v in base_metrics.items()}

        def note(zid: str, **info) -> None:
            if effects is not None:
                effects.setdefault(zid, []).append(info)

        closed = {e.strip() for e in (scenario.close_exits or []) if e and str(e).strip()}
        code_to_id = {meta.get("code"): zid for zid, meta in zone_meta.items()}

        affected_zone_ids: set[str] = set()
        for zid, meta in zone_meta.items():
            zone_exits = set(meta.get("exits") or [])
            if closed & zone_exits:
                affected_zone_ids.add(zid)

        # Adjacent spillover when a neighbor loses exit capacity
        spillover_ids: set[str] = set()
        for zid in affected_zone_ids:
            for adj_code in zone_meta[zid].get("adjacent") or []:
                adj_id = code_to_id.get(adj_code)
                if adj_id and adj_id not in affected_zone_ids:
                    spillover_ids.add(adj_id)

        horizon = max(1, int(scenario.horizon_minutes))
        sims = {
            zid: ZoneSim(code=zone_meta[zid]["code"], area=float(zone_meta[zid].get("area_m2") or 1.0),
                         people=max(0.0, m.density * float(zone_meta[zid].get("area_m2") or 1.0)),
                         exits=list(zone_meta[zid].get("exits") or []),
                         adjacent=[code_to_id[c] for c in (zone_meta[zid].get("adjacent") or []) if c in code_to_id and code_to_id[c] in metrics])
            for zid, m in metrics.items()
        }
        ingress = {zid for zid in metrics if zone_meta[zid].get("is_ingress")}
        vip_id = code_to_id.get((scenario.vip_zone or "").upper()) if scenario.vip_zone else None
        capacity = {e: gate_capacity(self.gate_widths.get(e)) for meta in zone_meta.values() for e in (meta.get('exits') or [])}
        trend = {zid: self.trends[meta['code']] for zid, meta in zone_meta.items() if meta.get('code') in self.trends}
        z0, q0, _ = simulate(sims, set(), horizon, ingress=ingress, capacity=capacity,
                             cap_scale=self.cap_scale, leave_scale=self.leave_scale)
        z1, q1, t1 = simulate(sims, closed, horizon, rain_mm=scenario.rainfall_mm_h, vip_zone=vip_id,
                              ingress=ingress, hold=bool(scenario.hold_ingress), capacity=capacity,
                              cap_scale=self.cap_scale, leave_scale=self.leave_scale, trend=trend)
        for zid, m in metrics.items():
            meta = zone_meta[zid]
            zone_exits = list(meta.get("exits") or [])
            lost = [e for e in zone_exits if e in closed]
            remaining = [e for e in zone_exits if e not in closed]
            meta["exits_effective"] = remaining
            p0, p1 = max(z0[zid].people, 1e-6), z1[zid].people
            if scenario.rainfall_mm_h > 0:
                note(zid, kind="rain", mm=scenario.rainfall_mm_h,
                     speed_cut_pct=100.0 * (1.0 - max(0.45, 1.0 - 0.035 * scenario.rainfall_mm_h)))
                m.weather_factor = min(1.0, scenario.rainfall_mm_h / 20.0)
                m.mean_speed *= max(0.45, 1.0 - 0.035 * scenario.rainfall_mm_h)
                m.opposing_flow = min(1.0, m.opposing_flow + 0.05 * (scenario.rainfall_mm_h / 20.0))
            if vip_id == zid:
                note(zid, kind="vip")
                m.group_cohesion = min(1.0, m.group_cohesion + 0.22)
            if lost:
                note(zid, kind="exit_closed", lost=lost, remaining=len(remaining), total=len(zone_exits))
            elif zid in spillover_ids:
                near_codes = [zone_meta[a]["code"] for a in affected_zone_ids
                              if meta.get("code") in (zone_meta[a].get("adjacent") or [])]
                note(zid, kind="spillover", **{"from": sorted(near_codes)})
            if scenario.hold_ingress and meta.get("is_ingress"):
                note(zid, kind="hold")
            # the changes below come from the flow model, not from fixed constants
            m.density = m.density * (p1 / p0)
            zone_cap = sum(capacity.get(e, DOOR_CAPACITY) for e in zone_exits) or DOOR_CAPACITY
            add = min(2.0, max(0.0, (q1[zid] - q0[zid]) / zone_cap))
            m.exit_pressure = min(2.0, m.exit_pressure + add)
            m.mean_speed *= max(0.4, 1.0 - 0.25 * min(1.0, add))
            surge = 3.0 * max(0.0, (p1 - p0) / p0)
            m.forecast_surge = min(2.0, m.forecast_surge + surge)
            m._surge_extra = surge
            if not remaining and t1[zid] >= 20 and t1[zid] >= 0.15 * p0:
                m.emergency_flag = 1.0
                m.exit_pressure = 2.0

        return metrics

    def _scenario_detail(self, scenario, base_metrics, zone_meta) -> dict[str, tuple[float, float, float]]:
        """(risk, people, people per m2) of every zone, by code, for a scenario."""
        meta = {zid: deepcopy(m) for zid, m in zone_meta.items()}
        metrics = self._apply_scenario(scenario, base_metrics, meta, None)
        states = {
            zid: ZoneNodeState(zone_id=zid, density=m.density, mean_speed=m.mean_speed,
                               outflow=max(0.1, m.mean_speed * (1.0 - min(m.exit_pressure, 1.0))),
                               inflow=0.2 + 0.1 * m.time_prior)
            for zid, m in metrics.items()
        }
        fc = self.forecaster.forecast(states, [scenario.horizon_minutes])
        out = {}
        for zid, m in metrics.items():
            fut = fc[zid][scenario.horizon_minutes]
            m.forecast_surge = min(2.0, self.forecaster.surge_feature(m.density, fut) + getattr(m, "_surge_extra", 0.0))
            risk, _, _ = self.risk_engine.evaluate(m, horizon_minutes=scenario.horizon_minutes)
            area = float(meta[zid].get("area_m2") or 1.0)
            out[meta[zid]["code"]] = (risk.dcrs, m.density * area, m.density)
        return out

    def _scenario_scores(self, scenario, base_metrics, zone_meta) -> dict[str, float]:
        """Zone risk (by code) for a scenario, using the current parameter scales."""
        return {c: v[0] for c, v in self._scenario_detail(scenario, base_metrics, zone_meta).items()}

    def minute_by_minute(self, scenario, base_metrics, zone_meta) -> dict[str, list[dict]]:
        """People, density and risk of every zone for each minute from now up to the horizon."""
        horizon = max(1, int(scenario.horizon_minutes))
        step = max(1, -(-horizon // 15))
        minutes = sorted({0, *range(step, horizon + 1, step), horizon})
        now = self.live_scores(base_metrics, zone_meta)
        out: dict[str, list[dict]] = {}
        for zid, m in base_metrics.items():
            code = zone_meta[zid]["code"]
            area = float(zone_meta[zid].get("area_m2") or 1.0)
            out.setdefault(code, []).append({"minute": 0, "people": round(m.density * area), "density": round(m.density, 2),
                                             "score": round(now.get(code, 0.0), 1), "band": self._band(now.get(code, 0.0))})
        for mi in minutes:
            if mi == 0:
                continue
            detail = self._scenario_detail(scenario.model_copy(update={"horizon_minutes": mi}), base_metrics, zone_meta)
            for code, (score, people, dens) in detail.items():
                out[code].append({"minute": mi, "people": round(people), "density": round(dens, 2),
                                  "score": round(score, 1), "band": self._band(score)})
        return out

    @staticmethod
    def _band(score: float) -> str:
        return "red" if score >= 80 else "orange" if score >= 60 else "yellow" if score >= 40 else "green"

    def live_scores(self, base_metrics, zone_meta) -> dict[str, float]:
        """Risk of every zone right now, by zone code (used by the accuracy check)."""
        out = {}
        for zid, m in base_metrics.items():
            risk, _, _ = self.risk_engine.evaluate(deepcopy(m), horizon_minutes=0)
            out[zone_meta[zid]["code"]] = risk.dcrs
        return out

    def baseline_forecast(self, base_metrics, zone_meta, horizon: int) -> dict[str, float]:
        """The no-change forecast per zone code."""
        return {c: v[0] for c, v in self._zone_scores({k: deepcopy(v) for k, v in base_metrics.items()}, zone_meta, horizon).items()}

    def _ranges(self, scenario, base_metrics, zone_meta, known: bool) -> dict[str, tuple[float, float]]:
        """Likely low/high risk per zone when the assumed numbers are off by a plausible amount."""
        cap_span, leave_span = (0.15, 0.30) if known else (0.30, 0.40)
        saved = (self.cap_scale, self.leave_scale)
        lo: dict[str, float] = {}
        hi: dict[str, float] = {}
        try:
            for c in (1 - cap_span, 1 + cap_span):
                for l in (1 - leave_span, 1 + leave_span):
                    self.cap_scale, self.leave_scale = c, l
                    for code, v in self._scenario_scores(scenario, base_metrics, zone_meta).items():
                        lo[code] = min(lo.get(code, v), v)
                        hi[code] = max(hi.get(code, v), v)
        finally:
            self.cap_scale, self.leave_scale = saved
        return {c: (lo[c], hi[c]) for c in lo}

    def run(
        self,
        *,
        scenario: SimulationScenario,
        base_metrics: dict[str, ZoneMetrics],
        zone_meta: dict[str, dict],
    ) -> SimulationResult:
        if not base_metrics or not zone_meta:
            return SimulationResult(
                scenario=scenario,
                predicted_peak_dcrs=0.0,
                baseline_peak_dcrs=0.0,
                dcrs_delta=0.0,
                congested_zones=[],
                recommended_actions=[],
                narrative="No twin metrics available for simulation.",
                zone_risks=[],
            )

        # Normalize VIP zone code
        if scenario.vip_zone:
            scenario = scenario.model_copy(update={"vip_zone": scenario.vip_zone.strip().upper() or None})

        # Deep-copy zone meta so exits_effective does not mutate live twin topology
        zone_meta = {zid: deepcopy(meta) for zid, meta in zone_meta.items()}

        baseline_peak = self._peak_from_metrics(
            {k: deepcopy(v) for k, v in base_metrics.items()},
            zone_meta,
            horizon_minutes=scenario.horizon_minutes,
        )

        before = self._zone_scores(
            {k: deepcopy(v) for k, v in base_metrics.items()}, zone_meta, scenario.horizon_minutes
        )
        effects: dict[str, list[dict]] = {}
        metrics = self._apply_scenario(scenario, base_metrics, zone_meta, effects)
        before_detail = self._zone_detail(
            {k: deepcopy(v) for k, v in base_metrics.items()}, scenario.horizon_minutes
        )
        explain_rows: list[dict] = []

        states = {
            zid: ZoneNodeState(
                zone_id=zid,
                density=m.density,
                mean_speed=m.mean_speed,
                outflow=max(0.1, m.mean_speed * (1.0 - min(m.exit_pressure, 1.0))),
                inflow=0.2 + 0.1 * m.time_prior,
            )
            for zid, m in metrics.items()
        }
        forecasts = self.forecaster.forecast(states, [scenario.horizon_minutes])

        peak = 0.0
        congested: list[str] = []
        best_actions = []
        zone_risks: list[dict] = []

        for zid, m in metrics.items():
            fut = forecasts[zid][scenario.horizon_minutes]
            m.forecast_surge = min(2.0, self.forecaster.surge_feature(m.density, fut) + getattr(m, '_surge_extra', 0.0))
            risk, feats, contribs = self.risk_engine.evaluate(
                m, horizon_minutes=scenario.horizon_minutes
            )
            code = zone_meta[zid]["code"]
            peak = max(peak, risk.dcrs)
            b_m, b_feats, b_contribs, b_dcrs = before_detail[zid]
            explain_rows.append(
                {
                    "code": code, "area": float(zone_meta[zid].get("area_m2") or 1.0),
                    "effects": effects.get(zid, []),
                    "m_before": b_m, "m_after": deepcopy(m),
                    "feats_before": b_feats, "feats_after": feats,
                    "contribs_before": b_contribs, "contribs_after": contribs,
                    "dcrs_before": b_dcrs, "dcrs_after": risk.dcrs, "band_after": risk.band.value,
                }
            )
            zone_risks.append(
                {
                    "zone_code": code,
                    "before": before[code][0],
                    "dcrs": round(risk.dcrs, 2),
                    "band": risk.band.value,
                    "density": round(m.density, 3),
                    "exit_pressure": round(m.exit_pressure, 3),
                    "forecast_density": round(float(fut), 3),
                    "exits_effective": zone_meta[zid].get("exits_effective", zone_meta[zid].get("exits", [])),
                    "exits": list(zone_meta[zid].get("exits") or []),
                }
            )
            if risk.dcrs >= 60:
                congested.append(code)
                weights = {k: getattr(self.risk_engine.weights, k) for k in feats}
                expl = self.xai.explain(
                    risk_id=risk.id,
                    zone_id=m.zone_id,
                    dcrs=risk.dcrs,
                    features=feats,
                    contributions=contribs,
                    weights=weights,
                )
                bundle = self.cdse.recommend(
                    alert_id=uuid4(),
                    risk=risk,
                    explanation=expl,
                    zone_code=code,
                    available_exits=zone_meta[zid].get(
                        "exits_effective", zone_meta[zid].get("exits", [])
                    ),
                    adjacent_zones=zone_meta[zid].get("adjacent", []),
                    feature_values=feats,
                )
                best_actions.extend(bundle.actions)

        all_exits = {e for m in zone_meta.values() for e in (m.get("exits") or [])}
        known = bool(all_exits) and all(e in self.gate_widths for e in all_exits)
        spans = self._ranges(scenario, base_metrics, zone_meta, known)
        for zr in zone_risks:
            lo, hi = spans.get(zr["zone_code"], (zr["dcrs"], zr["dcrs"]))
            zr["low"] = round(min(lo, zr["dcrs"]), 1)
            zr["high"] = round(max(hi, zr["dcrs"]), 1)
        zone_risks.sort(key=lambda r: r["dcrs"], reverse=True)
        delta = round(peak - baseline_peak, 2)

        parts = [
            f"Scenario '{scenario.name}' over {scenario.horizon_minutes} min → "
            f"peak DCRS {peak:.1f} (without changes {baseline_peak:.1f}, Δ {delta:+.1f})."
        ]
        if scenario.close_exits:
            parts.append(f"Closed exits: {', '.join(scenario.close_exits)}.")
        if scenario.rainfall_mm_h > 0:
            parts.append(f"Rainfall {scenario.rainfall_mm_h:.0f} mm/h.")
        if scenario.vip_zone:
            parts.append(f"VIP ingress in zone {scenario.vip_zone}.")
        parts.append(f"Congested zones: {', '.join(sorted(set(congested))) or 'none'}.")
        if delta > 0.5:
            parts.append("Predicted risk is higher than if nothing changes — prepare actions in advance.")
        elif delta < -0.5:
            parts.append("Predicted risk is lower than if nothing changes.")

        uniq = []
        seen = set()
        for a in best_actions:
            key = (a.action_type, a.title)
            if key not in seen:
                seen.add(key)
                uniq.append(a)

        options = []
        if zone_risks and (peak - baseline_peak > 0.5 or peak >= 40):
            options = self._response_options(scenario, base_metrics, zone_meta, zone_risks[0]["zone_code"])

        explanations = build_explanations(zones=explain_rows, horizon=scenario.horizon_minutes)
        for zr in zone_risks:
            zr["trend_pct"] = round(100.0 * self.trends.get(zr["zone_code"], 0.0), 1)
        timeline = self.minute_by_minute(scenario, base_metrics, zone_meta)
        return SimulationResult(
            explanations=explanations,
            timeline=timeline,
            learning=self.learning,
            assumptions=build_assumptions(scenario, known_widths=known, learning=self.learning),
            options=options,
            scenario=scenario,
            predicted_peak_dcrs=round(peak, 2),
            baseline_peak_dcrs=round(baseline_peak, 2),
            dcrs_delta=delta,
            congested_zones=sorted(set(congested)),
            recommended_actions=uniq[:8],
            narrative=" ".join(parts),
            zone_risks=zone_risks,
            generated_at=time.time(),
            confidence="medium" if known else "low",
            confidence_reason=(
                "Gate widths are entered for every exit." if known
                else "Gate widths have not been entered for every exit, so a default width is assumed."
            ),
        )
