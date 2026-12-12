"use client";

import { AnalysisData, getApiBase } from "@/services/api";
import { getToken } from "@/services/auth";
import { BandBadge, Section } from "@/components/console/ui";

/** One analysis result, shown the same way for an uploaded video and for live CCTV. */
export function AnalysisResult({ result: lastResult }: { result: AnalysisData }) {
  const zoneRows = Object.entries(lastResult.zone_summary || lastResult.summary.zone_summary || {});
  const densityMode = lastResult.backend === "density-map";
  const withToken = (url: string) => `${getApiBase()}${url}?token=${encodeURIComponent(getToken() || "")}`;

  return (
          <Section
            title="Result"
            hint={
              lastResult.peak_band
                ? `Highest risk in zone ${lastResult.peak_zone}, score ${lastResult.peak_dcrs?.toFixed?.(0)}`
                : "Zone counts for this clip"
            }
          >
            {lastResult.annotated_url ? (
              <video
                key={lastResult.annotated_url}
                className="mb-4 aspect-video w-full rounded-lg bg-black object-contain"
                controls
                autoPlay
                muted
                playsInline
                poster={lastResult.preview_url ? withToken(lastResult.preview_url) : undefined}
                src={withToken(lastResult.annotated_url)}
              />
            ) : lastResult.preview_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={withToken(lastResult.preview_url)} alt="Annotated detection preview" className="mb-4 w-full rounded-lg" />
            ) : null}

            <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
              {zoneRows.map(([code, z]) => {
                const risk = lastResult.risk_by_zone?.[code];
                const band = risk?.band ? String(risk.band) : "";
                return (
                  <div key={code} className="rounded-lg border border-line bg-soft/60 p-3">
                    <div className="flex items-center justify-between gap-1 text-xs text-mist">
                      Zone {code}
                      {risk && <BandBadge band={band}>{risk.dcrs?.toFixed(0)}</BandBadge>}
                    </div>
                    <div className="mt-1 font-display text-2xl font-semibold text-ink">{z.latest_count}</div>
                    <div className="text-xs text-mist">people, {z.density?.toFixed(2)}/m²</div>
                  </div>
                );
              })}
            </div>

            <details className="mt-4 rounded-lg border border-line">
              <summary className="cursor-pointer px-3 py-2.5 text-sm font-semibold text-ink">Count timeline</summary>
              <div className="max-h-48 overflow-auto border-t border-line px-3 py-2 text-xs text-mist">
                {(lastResult.timeline || []).slice(0, 20).map((p) => (
                  <div key={p.frame_index} className="py-0.5">
                    {p.time_sec?.toFixed(1)}s: {p.count} {densityMode ? "people" : "tracked"}
                    {p.zone_counts ? ` (${Object.entries(p.zone_counts).map(([k, v]) => `${k} ${v}`).join(", ")})` : ""}
                  </div>
                ))}
                {!lastResult.timeline?.length && <div className="text-signal-orange">No frames could be read from this video.</div>}
              </div>
            </details>
          </Section>
  );
}
