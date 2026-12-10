
"use client";

import { TwinZoneCard } from "@/services/api";
import { BAND_BG, BandBadge, Empty, Section } from "@/components/console/ui";
import { Icon } from "@/components/console/icons";

const FEATURE_LABELS: Record<string, string> = {
  density_norm: "Crowd density vs safe capacity",
  speed_drop: "Walking speed drop vs baseline",
  opposing_flow: "Opposing / conflicting movement",
  group_cohesion: "Dense group formation",
  abnormal_motion: "Abnormal motion / turbulence",
  exit_pressure: "Exit queue pressure",
  weather_factor: "Adverse weather impact",
  time_prior: "Event-phase congestion prior",
  historical_hotspot: "Historical hotspot pattern",
  emergency_flag: "Active emergency event",
  forecast_surge: "Predicted surge in next horizon",
};

export function RiskCards({
  zones,
  limit = 3,
}: {
  zones: TwinZoneCard[];
  limit?: number;
}) {
  const sorted = [...(zones ?? [])]
    .sort(
      (a, b) =>
        Number(b?.risk?.dcrs ?? 0) - Number(a?.risk?.dcrs ?? 0)
    )
    .slice(0, limit);

  return (
    <Section title="Why these scores" hint="What is pushing each zone up" className="h-full">
      <div className="space-y-2">
        {sorted.map((z, i) => {
          const contribs = (z.explanation?.contributions ?? []).slice(0, 5);
          const maxImpact = Math.max(0.01, ...contribs.map((c) => Math.abs(Number(c.contribution) || 0)));
          const count = Number(z.metrics?.count ?? 0);
          const density = Number(z.metrics?.density ?? 0);
          const meanSpeed = Number(z.metrics?.mean_speed ?? 0);
          const dcrs = Number(z.risk?.dcrs ?? 0);
          const band = z.risk?.band ?? "green";

          return (
            <details key={z.zone.id} className="group rounded-lg border border-line bg-soft/60" open={i === 0}>
              <summary className="flex cursor-pointer list-none items-center gap-3 p-3">
                <BandBadge band={band}>{band === "unmonitored" ? "—" : dcrs.toFixed(0)}</BandBadge>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-ink">
                    {z.zone.code} · {z.zone.name}
                  </span>
                  <span className="block truncate text-xs text-mist">
                    {count} people, {density.toFixed(2)}/m², {meanSpeed.toFixed(2)} m/s
                  </span>
                </span>
                <Icon name="chevron" className="text-mist transition-transform group-open:rotate-180" />
              </summary>

              <div className="space-y-2.5 border-t border-line p-3">
                {contribs.length > 0 ? (
                  contribs.map((c, index) => {
                    const contribution = Number(c.contribution) || 0;
                    return (
                      <div key={`${c.feature}-${index}`}>
                        <div className="mb-1 flex justify-between gap-2 text-xs">
                          <span className="min-w-0 text-ink">{FEATURE_LABELS[c.feature] || c.label || c.feature}</span>
                          <span className="shrink-0 text-mist">
                            {contribution >= 0 ? "+" : ""}
                            {contribution.toFixed(2)}
                          </span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-line">
                          <div
                            className={`h-full rounded-full ${BAND_BG[band]}`}
                            style={{ width: `${Math.min(100, (Math.abs(contribution) / maxImpact) * 100)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <p className="whitespace-pre-line text-xs text-mist">
                    {z.explanation?.narrative ?? "No explanation available for this zone yet."}
                  </p>
                )}
              </div>
            </details>
          );
        })}

        {!sorted.length && <Empty title="No zone scores yet">Scores appear after the first analysis run.</Empty>}
      </div>
    </Section>
  );
}
