"use client";

import { TwinZoneCard } from "@/services/api";
import { BAND_BG, BAND_TEXT, BandBadge } from "@/components/console/ui";

/** Compact ranked view of every zone: who is worst, how bad, and why at a glance. */
export function ZoneRankList({ zones }: { zones: TwinZoneCard[] }) {
  const sorted = [...zones].sort((a, b) => b.risk.dcrs - a.risk.dcrs);
  return (
    <div className="panel flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <h2 className="text-sm font-semibold text-ink">Zones by risk</h2>
        <span className="font-mono text-[11px] text-mist">{sorted.length} zones</span>
      </div>
      <ul className="divide-y divide-line">
        {sorted.map((z, i) => {
          const band = z.risk.band || "green";
          return (
            <li key={z.zone.id} className="px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="font-mono text-[11px] text-mist">#{i + 1}</span>
                  <span className="truncate text-sm font-medium text-ink">
                    {z.zone.code} · {z.zone.name}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <BandBadge band={band} />
                  <span className={`font-mono text-lg font-semibold ${BAND_TEXT[band] || "text-ink"}`}>
                    {z.risk.dcrs?.toFixed(0)}
                  </span>
                </div>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-soft">
                <div
                  className={`h-full rounded-full ${BAND_BG[band] || "bg-accent"}`}
                  style={{ width: `${Math.min(100, Math.max(2, z.risk.dcrs))}%` }}
                />
              </div>
              <div className="mt-1.5 flex flex-wrap gap-x-3 font-mono text-[11px] text-mist">
                <span>{z.metrics.count} ppl</span>
                <span>{z.metrics.density?.toFixed(2)} /m²</span>
                <span>{z.metrics.mean_speed?.toFixed(2)} m/s</span>
              </div>
            </li>
          );
        })}
        {!sorted.length && <li className="px-4 py-6 text-sm text-mist">No zone data yet. Upload a clip in Video Upload.</li>}
      </ul>
    </div>
  );
}
