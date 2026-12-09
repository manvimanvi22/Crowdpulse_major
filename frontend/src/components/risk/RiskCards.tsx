
"use client";

import { TwinZoneCard } from "@/services/api";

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
    <div className="panel panel-risk p-3">
      <h2 className="mb-3 text-sm font-semibold text-ink">
        Explainable risk
      </h2>

      <div className="space-y-2">
        {sorted.map((z) => {
          const contribs = (
            z.explanation?.contributions ?? []
          ).slice(0, 5);

          const maxImpact = Math.max(
            1,
            ...contribs.map((c) =>
              Math.abs(Number(c.contribution) || 0)
            )
          );

          const count = Number(z.metrics?.count ?? 0);
          const density = Number(z.metrics?.density ?? 0);
          const meanSpeed = Number(z.metrics?.mean_speed ?? 0);
          const dcrs = Number(z.risk?.dcrs ?? 0);
          const band = z.risk?.band ?? "green";

          return (
            <details
              key={z.zone.id}
              className="rounded-lg border border-line bg-soft/40 p-3"
              open={band === "red" || band === "orange"}
            >
              <summary className="cursor-pointer list-none">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-medium">
                      Zone {z.zone.code} — {z.zone.name}
                    </div>

                    <div className="font-mono text-xs text-mist">
                      {count} ppl · {density.toFixed(2)}/m² ·{" "}
                      {meanSpeed.toFixed(2)} m/s
                    </div>
                  </div>

                  <div
                    className={`rounded px-2 py-1 font-mono text-sm ${
                      band === "red"
                        ? "bg-signal-red/20 text-signal-red"
                        : band === "orange"
                          ? "bg-signal-orange/20 text-signal-orange"
                          : band === "yellow"
                            ? "bg-signal-yellow/20 text-signal-yellow"
                            : "bg-signal-green/20 text-signal-green"
                    }`}
                  >
                    {dcrs.toFixed(0)}
                  </div>
                </div>
              </summary>

              {contribs.length > 0 ? (
                <div className="mt-3 space-y-2 border-t border-line pt-2">
                  <div className="text-[11px] font-medium uppercase tracking-wide text-mist">
                    Why this score
                  </div>

                  {contribs.map((c, index) => {
                    const label =
                      FEATURE_LABELS[c.feature] || c.feature;

                    const contribution =
                      Number(c.contribution) || 0;

                    const value = Number(c.value) || 0;

                    const pct = Math.min(
                      100,
                      (Math.abs(contribution) / maxImpact) * 100
                    );

                    return (
                      <div key={`${c.feature}-${index}`}>
                        <div className="mb-0.5 flex justify-between gap-2 font-mono text-[10px] text-ink/75">
                          <span className="truncate">
                            {label}
                          </span>

                          <span>
                            {value.toFixed(2)} ·{" "}
                            {contribution >= 0 ? "+" : ""}
                            {contribution.toFixed(2)}
                          </span>
                        </div>

                        <div className="h-1.5 overflow-hidden rounded bg-soft">
                          <div
                            className="h-full rounded bg-accent/80"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <pre className="mt-2 whitespace-pre-wrap font-mono text-[11px] text-ink/75">
                  {z.explanation?.narrative ??
                    "No risk explanation available yet."}
                </pre>
              )}
            </details>
          );
        })}

        {!sorted.length && (
          <p className="text-sm text-mist">
            No zone risk yet.
          </p>
        )}
      </div>
    </div>
  );
}
