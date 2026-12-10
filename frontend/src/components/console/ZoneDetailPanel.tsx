"use client";

import type { TwinZoneCard } from "@/services/api";
import { BAND_BG, BAND_TEXT, BandBadge, Empty, Section } from "@/components/console/ui";

const LABELS: Record<string, string> = {
  density_norm: "Crowd density vs safe capacity",
  speed_drop: "Walking speed drop",
  opposing_flow: "Opposing movement",
  group_cohesion: "Dense groups forming",
  abnormal_motion: "Abnormal motion",
  exit_pressure: "Exit queue pressure",
  weather_factor: "Weather",
  time_prior: "Event phase congestion",
  historical_hotspot: "Known hotspot",
  emergency_flag: "Active emergency",
  forecast_surge: "Predicted surge",
};

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-line bg-soft/60 p-3">
      <dt className="text-xs text-mist">{label}</dt>
      <dd className="mt-0.5 font-display text-2xl font-semibold leading-tight text-ink">{value}</dd>
    </div>
  );
}

const num = (v: unknown) => Number(v ?? 0);

export function ZoneDetailPanel({ zone }: { zone: TwinZoneCard | null }) {
  if (!zone) {
    return (
      <Section title="Zone details">
        <Empty title="Select a zone">Choose a zone on the map to see its numbers and why it scored what it did.</Empty>
      </Section>
    );
  }

  const band = zone.risk?.band || "green";
  const contribs = [...(zone.explanation?.contributions ?? [])]
    .filter((c) => c && Number.isFinite(Number(c.contribution)))
    .sort((a, b) => Math.abs(Number(b.contribution)) - Math.abs(Number(a.contribution)))
    .slice(0, 6);
  const max = Math.max(0.01, ...contribs.map((c) => Math.abs(Number(c.contribution))));
  const forecast = Object.entries(zone.forecast_density ?? {});
  const exits = zone.zone.exits ?? [];

  return (
    <Section
      title={zone.zone.name}
      hint={`Zone ${zone.zone.code}${exits.length ? `, exits ${exits.join(" and ")}` : ""}`}
      action={<BandBadge band={band} />}
    >
      <div className="flex items-baseline gap-2">
        <span className={`font-display text-5xl font-bold leading-none ${BAND_TEXT[band] || "text-ink"}`}>
          {band === "unmonitored" ? "—" : num(zone.risk?.dcrs).toFixed(0)}
        </span>
        <span className="text-sm text-mist">{band === "unmonitored" ? "not analysed yet" : "risk score out of 100"}</span>
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-2">
        <Stat label="People" value={num(zone.metrics?.count).toLocaleString()} />
        <Stat label="Density per m²" value={num(zone.metrics?.density).toFixed(2)} />
        <Stat label="Walking speed (m/s)" value={num(zone.metrics?.mean_speed).toFixed(2)} />
        <Stat label="Opposing flow" value={num(zone.metrics?.opposing_flow).toFixed(2)} />
        {zone.zone.area_m2 != null && <Stat label="Area (m²)" value={num(zone.zone.area_m2).toLocaleString()} />}
        {zone.zone.capacity != null && <Stat label="Capacity" value={num(zone.zone.capacity).toLocaleString()} />}
      </dl>

      {contribs.length > 0 ? (
        <div className="mt-5">
          <h3 className="mb-2.5 text-sm font-semibold text-ink">What drives this score</h3>
          <ul className="space-y-2.5">
            {contribs.map((c, i) => {
              const value = Number(c.contribution);
              return (
                <li key={`${c.feature}-${i}`}>
                  <div className="mb-1 flex justify-between gap-2 text-xs">
                    <span className="text-ink">{LABELS[c.feature] || c.label || c.feature}</span>
                    <span className="text-mist">
                      {value >= 0 ? "+" : ""}
                      {value.toFixed(2)}
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-line">
                    <div className={`h-full rounded-full ${BAND_BG[band]}`} style={{ width: `${(Math.abs(value) / max) * 100}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ) : (
        zone.explanation?.narrative && (
          <p className="mt-5 whitespace-pre-line text-sm leading-relaxed text-ink">{zone.explanation.narrative}</p>
        )
      )}

      {forecast.length > 0 && (
        <div className="mt-5">
          <h3 className="mb-2 text-sm font-semibold text-ink">Forecast density</h3>
          <div className="flex flex-wrap gap-2">
            {forecast.map(([key, value]) => (
              <span key={key} className="chip">
                In {key} min <b className="text-ink">{num(value).toFixed(2)}/m²</b>
              </span>
            ))}
          </div>
        </div>
      )}
    </Section>
  );
}
