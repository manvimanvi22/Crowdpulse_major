
"use client";

import type { TwinZoneCard } from "@/services/api";
import { BAND_BG, BAND_TEXT, BandBadge, Empty } from "@/components/console/ui";

const LABELS: Record<string, string> = {
  density_norm: "Crowd density vs safe capacity",
  speed_drop: "Walking speed drop",
  opposing_flow: "Opposing movement",
  group_cohesion: "Dense group formation",
  abnormal_motion: "Abnormal motion",
  exit_pressure: "Exit queue pressure",
  weather_factor: "Weather impact",
  time_prior: "Event-phase prior",
  historical_hotspot: "Historical hotspot",
  emergency_flag: "Active emergency",
  forecast_surge: "Predicted surge",
};

function Stat({
  label,
  value,
  unit,
}: {
  label: string;
  value: string;
  unit?: string;
}) {
  return (
    <div className="rounded-lg border border-line bg-soft/40 px-3 py-2.5">
      <div className="text-[11px] uppercase tracking-wider text-mist">
        {label}
      </div>
      <div className="mt-0.5 font-mono text-base font-semibold text-ink">
        {value}
        {unit && (
          <span className="ml-1 text-[11px] font-normal text-mist">
            {unit}
          </span>
        )}
      </div>
    </div>
  );
}

export function ZoneDetailPanel({
  zone,
}: {
  zone: TwinZoneCard | null;
}) {
  if (!zone) {
    return (
      <div className="panel">
        <Empty title="Select a zone">
          Click a zone on the twin to see its live metrics and why it scored
          what it did.
        </Empty>
      </div>
    );
  }

  const risk = zone.risk;
  const metrics = zone.metrics;
  const explanation = zone.explanation;

  const band = risk?.band || "green";

  const contribs = [...(explanation?.contributions ?? [])]
    .filter(
      (c) => c && Number.isFinite(Number(c.contribution))
    )
    .sort(
      (a, b) =>
        Math.abs(Number(b.contribution)) -
        Math.abs(Number(a.contribution))
    )
    .slice(0, 6);

  const max = Math.max(
    ...contribs.map((c) => Math.abs(Number(c.contribution))),
    0.01
  );

  const forecast = Object.entries(zone.forecast_density ?? {});

  return (
    <div className="panel">
      <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
        <div className="min-w-0">
          <div className="text-xs text-mist">
            Zone {zone.zone.code}
          </div>
          <h2 className="truncate text-base font-semibold text-ink">
            {zone.zone.name}
          </h2>
        </div>

        <div className="text-right">
          <div
            className={`font-mono text-3xl font-semibold leading-none ${
              BAND_TEXT[band] || "text-ink"
            }`}
          >
            {Number(risk?.dcrs ?? 0).toFixed(0)}
          </div>
          <div className="mt-1.5">
            <BandBadge band={band} />
          </div>
        </div>
      </div>

      <div className="space-y-5 p-5">
        <div className="grid grid-cols-2 gap-2.5">
          <Stat
            label="People"
            value={Number(metrics?.count ?? 0).toLocaleString()}
          />

          <Stat
            label="Density"
            value={Number(metrics?.density ?? 0).toFixed(2)}
            unit="/m²"
          />

          <Stat
            label="Mean speed"
            value={Number(metrics?.mean_speed ?? 0).toFixed(2)}
            unit="m/s"
          />

          <Stat
            label="Opposing flow"
            value={Number(metrics?.opposing_flow ?? 0).toFixed(2)}
          />

          {zone.zone.area_m2 != null && (
            <Stat
              label="Area"
              value={Number(zone.zone.area_m2).toLocaleString()}
              unit="m²"
            />
          )}

          {zone.zone.capacity != null && (
            <Stat
              label="Capacity"
              value={Number(zone.zone.capacity).toLocaleString()}
            />
          )}
        </div>

        {explanation?.narrative && (
          <p className="whitespace-pre-line text-sm leading-relaxed text-ink/90">
            {explanation.narrative}
          </p>
        )}

        {contribs.length > 0 && (
          <div>
            <h3 className="mb-2.5 text-xs font-medium uppercase tracking-wider text-mist">
              What drives this score
            </h3>

            <ul className="space-y-2.5">
              {contribs.map((c, index) => {
                const contribution = Number(c.contribution);

                return (
                  <li key={`${c.feature}-${index}`}>
                    <div className="mb-1 flex justify-between gap-2 text-xs">
                      <span className="text-ink">
                        {c.label || LABELS[c.feature] || c.feature}
                      </span>

                      <span className="font-mono text-mist">
                        {contribution >= 0 ? "+" : ""}
                        {contribution.toFixed(2)}
                      </span>
                    </div>

                    <div className="h-1.5 overflow-hidden rounded-full bg-soft">
                      <div
                        className={`h-full rounded-full ${
                          BAND_BG[band] || "bg-accent"
                        }`}
                        style={{
                          width: `${Math.max(
                            3,
                            (Math.abs(contribution) / max) * 100
                          )}%`,
                        }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {forecast.length > 0 && (
          <div>
            <h3 className="mb-2 text-xs font-medium uppercase tracking-wider text-mist">
              Forecast density
            </h3>

            <div className="flex flex-wrap gap-2">
              {forecast.map(([key, value]) => (
                <span key={key} className="chip">
                  {key}{" "}
                  <b className="font-mono text-ink">
                    {Number(value).toFixed(2)}
                  </b>
                </span>
              ))}
            </div>
          </div>
        )}

        {(zone.zone.exits ?? []).length > 0 && (
          <div className="text-xs text-mist">
            Exits:{" "}
            <span className="font-mono text-ink">
              {zone.zone.exits.join(", ")}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
