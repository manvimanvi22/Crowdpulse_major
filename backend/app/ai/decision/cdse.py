
"""Cognitive Decision Support Engine (CDSE) — ML-first recommendations.

Primary intelligence: Gradient Boosting multi-label action recommender.
Secondary layer: hard safety constraints and monitored-zone validation.
"""

from __future__ import annotations

from uuid import UUID, uuid4

from app.ai.decision.ml_recommender import (
    apply_safety_constraints,
    get_action_recommender,
)
from app.domain.entities.crowd import (
    ActionType,
    DecisionAction,
    DecisionBundle,
    RiskExplanation,
    RiskScore,
)


class CognitiveDecisionSupportEngine:
    """ML-based decision support with cross-zone safety validation."""

    def __init__(self):
        self.recommender = get_action_recommender()

    def _action_card(
        self,
        action_type: ActionType,
        *,
        zone_code: str,
        available_exits: list[str],
        adjacent_zones: list[str],
        score: float,
        priority: int,
        risk: RiskScore,
        redirect_target: str | None = None,
        redirect_exit: str | None = None,
        redirect_serving_zone: str | None = None,
        all_zone_risks: dict[str, float] | None = None,
    ) -> DecisionAction:

        all_zone_risks = all_zone_risks or {}

        # OPEN EXIT
        if action_type == ActionType.OPEN_EXIT:

            # No monitored adjacent zone has an available exit.
            if redirect_exit is None:
                return DecisionAction(
                    action_type=action_type,
                    title="No adjacent exit with data",
                    payload={
                        "exit": None,
                        "zone": zone_code,
                        "serving_zone": None,
                        "reason": "No adjacent exit with data is available.",
                    },
                    priority=priority,
                    confidence=round(score, 3),
                )

            # A valid exit is available from a monitored adjacent zone.
            return DecisionAction(
                action_type=action_type,
                title=(
                    f"Open {redirect_exit} — alternative for Zone {zone_code} "
                    f"(vs Zone {zone_code})"
                ),
                payload={
                    "exit": redirect_exit,
                    "zone": zone_code,
                    "serving_zone": redirect_serving_zone,
                },
                priority=priority,
                confidence=round(score, 3),
            )

        # DEPLOY SECURITY GUARDS
        if action_type == ActionType.DEPLOY_GUARDS:
            guards = 5 if risk.dcrs >= 80 else 3
            return DecisionAction(
                action_type=action_type,
                title=f"Deploy {guards} Security Guards to {zone_code}",
                payload={"zone": zone_code, "guards": guards},
                priority=priority,
                confidence=round(score, 3),
            )

        # REDIRECT CROWD TO ANOTHER ZONE
        if action_type == ActionType.REDIRECT_ZONE:

            if redirect_target is None:
                return DecisionAction(
                    action_type=action_type,
                    title="Unavailable: no adjacent monitored zones with active data",
                    payload={
                        "from": zone_code,
                        "to": None,
                        "source_dcrs": risk.dcrs,
                        "target_dcrs": None,
                        "reason": (
                            "No adjacent monitored zones with active data. "
                            "The system cannot safely redirect the crowd."
                        ),
                    },
                    priority=priority,
                    confidence=round(score, 3),
                )

            return DecisionAction(
                action_type=action_type,
                title=(
                    f"Redirect Crowd to Zone {redirect_target} "
                    f"vs Zone {zone_code}"
                ),
                payload={
                    "from": zone_code,
                    "to": redirect_target,
                    "source_dcrs": risk.dcrs,
                    "target_dcrs": all_zone_risks.get(redirect_target),
                },
                priority=priority,
                confidence=round(score, 3),
            )

        # PUBLIC ANNOUNCEMENT
        if action_type == ActionType.ACTIVATE_PA:
            return DecisionAction(
                action_type=action_type,
                title="Activate Public Announcement — Slow Movement / Follow Marshals",
                payload={
                    "zone": zone_code,
                    "message": (
                        f"Attention in {zone_code}: please move calmly toward marked exits "
                        "and follow security instructions."
                    ),
                },
                priority=priority,
                confidence=round(score, 3),
            )

        # EVACUATION ROUTING
        if action_type == ActionType.ROUTE_EVACUATION:
            return DecisionAction(
                action_type=action_type,
                title="Prefer alternate evacuation corridor",
                payload={"zone": zone_code, "avoid_saturated_exits": True},
                priority=priority,
                confidence=round(score, 3),
            )

        # MEDICAL TEAM
        if action_type == ActionType.DEPLOY_MEDICAL:
            return DecisionAction(
                action_type=action_type,
                title="Stage medical team near congestion edge",
                payload={"zone": zone_code, "teams": 1},
                priority=priority,
                confidence=round(score, 3),
            )

        # HOLD INGRESS
        if action_type == ActionType.HOLD_INGRESS:
            return DecisionAction(
                action_type=action_type,
                title="Temporarily hold ingress into high-risk zone",
                payload={"zone": zone_code, "minutes": 10},
                priority=priority,
                confidence=round(score, 3),
            )

        return DecisionAction(
            action_type=action_type,
            title=f"Restrict secondary exit in {zone_code}",
            payload={"zone": zone_code},
            priority=priority,
            confidence=round(score, 3),
        )

    def recommend(
        self,
        *,
        alert_id: UUID | None,
        risk: RiskScore,
        explanation: RiskExplanation,
        zone_code: str,
        available_exits: list[str],
        adjacent_zones: list[str],
        feature_values: dict[str, float] | None = None,
        all_zone_risks: dict[str, float] | None = None,
        all_zone_exits: dict[str, list[str]] | None = None,
    ) -> DecisionBundle:

        alert_id = alert_id or uuid4()

        features = feature_values or {
            c.feature: c.value for c in explanation.contributions
        }

        # Only zones with actual monitoring data are eligible.
        all_zone_risks = all_zone_risks or {}
        all_zone_exits = all_zone_exits or {}

        monitored_adjacent = [
            zone
            for zone in adjacent_zones
            if zone in all_zone_risks
            and all_zone_risks[zone] is not None
        ]

        # Select the adjacent monitored zone with the lowest DCRS.
        monitored_adjacent.sort(
            key=lambda zone: all_zone_risks[zone]
        )

        redirect_target = (
            monitored_adjacent[0] if monitored_adjacent else None
        )

        # Select an exit served by the safest monitored adjacent zone.
        redirect_exit = None
        redirect_serving_zone = None

        for zone in monitored_adjacent:
            exits = all_zone_exits.get(zone, [])
            if exits:
                redirect_exit = exits[0]
                redirect_serving_zone = zone
                break

        # Only pass validated destinations to the safety layer.
        safe_exits = [redirect_exit] if redirect_exit else []
        safe_adjacent = [redirect_target] if redirect_target else []

        ranked = self.recommender.recommend(
            dcrs=risk.dcrs,
            band=risk.band.value,
            features=features,
            threshold=0.45,
            top_k=6,
        )

        # Preserve original model output to explain unavailable options.
        model_ranked = list(ranked)

        ranked = apply_safety_constraints(
            ranked,
            available_exits=safe_exits,
            adjacent_zones=safe_adjacent,
        )

        actions = [
            self._action_card(
                r.action_type,
                zone_code=zone_code,
                available_exits=safe_exits,
                adjacent_zones=safe_adjacent,
                score=r.score,
                priority=r.priority,
                risk=risk,
                redirect_target=redirect_target,
                redirect_exit=redirect_exit,
                redirect_serving_zone=redirect_serving_zone,
                all_zone_risks=all_zone_risks,
            )
            for r in ranked
        ]

        # Report unavailable redirection instead of silently removing it.
        if (
            redirect_target is None
            and any(
                r.action_type == ActionType.REDIRECT_ZONE
                for r in model_ranked
            )
            and not any(
                a.action_type == ActionType.REDIRECT_ZONE
                for a in actions
            )
        ):
            source = next(
                r for r in model_ranked
                if r.action_type == ActionType.REDIRECT_ZONE
            )

            actions.append(
                self._action_card(
                    ActionType.REDIRECT_ZONE,
                    zone_code=zone_code,
                    available_exits=[],
                    adjacent_zones=[],
                    score=source.score,
                    priority=source.priority,
                    risk=risk,
                    redirect_target=None,
                    all_zone_risks=all_zone_risks,
                )
            )

        # Report unavailable exits instead of silently removing them.
        if (
            redirect_exit is None
            and any(
                r.action_type == ActionType.OPEN_EXIT
                for r in model_ranked
            )
            and not any(
                a.action_type == ActionType.OPEN_EXIT
                for a in actions
            )
        ):
            source = next(
                r for r in model_ranked
                if r.action_type == ActionType.OPEN_EXIT
            )

            actions.append(
                self._action_card(
                    ActionType.OPEN_EXIT,
                    zone_code=zone_code,
                    available_exits=[],
                    adjacent_zones=[],
                    score=source.score,
                    priority=source.priority,
                    risk=risk,
                    redirect_exit=None,
                )
            )

        top_feats = ", ".join(
            f"{n}={v:.2f}"
            for n, v in self.recommender.top_feature_importances(3)
        )

        confs = ", ".join(
            f"{a.action_type.value}:{a.confidence:.2f}"
            for a in actions[:3]
        ) or "none"

        if redirect_target is None:
            cross_zone_note = (
                "No adjacent monitored zones with active data. "
                "The system cannot safely redirect the crowd."
            )
        else:
            cross_zone_note = (
                f"Safest adjacent monitored zone is {redirect_target} "
                f"(DCRS={all_zone_risks[redirect_target]:.1f})."
            )

        if redirect_exit is None:
            exit_note = "No adjacent exit with data is available."
        else:
            exit_note = (
                f"Selected monitored adjacent exit: {redirect_exit}, "
                f"served by Zone {redirect_serving_zone}."
            )

        rationale = (
            f"Gradient Boosting recommender selected {len(actions)} actions "
            f"for zone {zone_code} (DCRS={risk.dcrs:.1f}, "
            f"band={risk.band.value}). "
            f"Model confidences [{confs}]. "
            f"Top model features: {top_feats}. "
            f"{cross_zone_note} {exit_note} "
            "Safety constraints filtered unsafe actions."
        )

        return DecisionBundle(
            alert_id=alert_id,
            zone_id=risk.zone_id,
            dcrs=risk.dcrs,
            actions=actions,
            rationale=rationale,
        )
