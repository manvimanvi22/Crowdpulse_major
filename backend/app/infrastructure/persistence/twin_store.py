
from __future__ import annotations

from app.domain.entities.crowd import ZoneMetrics


class TwinStateStore:
    """Runtime twin cache for live metrics/alerts."""

    def __init__(self):
        self.venue: dict = {
            "id": "",
            "name": "",
            "zones": [],
            "cameras": [],
        }
        self.metrics: dict[str, ZoneMetrics] = {}
        self.latest_risks: dict[str, dict] = {}
        self.alerts: list[dict] = []
        self.decisions: list[dict] = []

    def _no_data_card(self, zone: dict) -> dict:
        return {
            "zone": zone,
            "status": "no_data",
            "metrics": None,
            "risk": {
                "dcrs": None,
                "band": "unmonitored",
            },
            "explanation": None,
            "features": {},
            "forecast_density": {},
        }

    def _initialize_no_data_cards(self) -> None:
        self.latest_risks = {
            z["id"]: self._no_data_card(z)
            for z in self.venue.get("zones", [])
        }

    def load_venue(self, venue: dict) -> None:
        self.venue = venue
        self.metrics = {}
        self.alerts = []
        self.decisions = []
        self._initialize_no_data_cards()

    def update_venue(self, venue: dict) -> None:
        """Apply edited venue details without losing live scores or alerts."""
        self.venue = venue
        zones = self.zone_meta_by_id()
        for zone_id, card in self.latest_risks.items():
            if zone_id in zones:
                card["zone"] = zones[zone_id]

    def reset_all_to_no_data(self) -> None:
        self.metrics.clear()
        self.alerts.clear()
        self.decisions.clear()
        self._initialize_no_data_cards()

    def set_zone_metrics(self, zone_id: str, metrics: ZoneMetrics) -> None:
        self.metrics[zone_id] = metrics

        # Keep the zone card available until risk evaluation updates it.
        zone = self.zone_meta_by_id().get(zone_id)
        if zone is not None:
            self.latest_risks.setdefault(
                zone_id, self._no_data_card(zone)
            )

    def zone_meta_by_id(self) -> dict[str, dict]:
        return {
            z["id"]: z
            for z in self.venue.get("zones", [])
        }

    def adjacency(self) -> dict[str, list[str]]:
        code_to_id = {
            z["code"]: z["id"]
            for z in self.venue.get("zones", [])
        }
        return {
            z["id"]: [
                code_to_id[c]
                for c in z.get("adjacent", [])
                if c in code_to_id
            ]
            for z in self.venue.get("zones", [])
        }


twin_store = TwinStateStore()
