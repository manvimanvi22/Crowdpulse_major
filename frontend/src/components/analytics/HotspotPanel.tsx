"use client";

import { useEffect, useState } from "react";
import { fetchHotspots, HotspotRow } from "@/services/api";
import { BAND_NAME, BandBadge, Empty, Section } from "@/components/console/ui";
import { HotspotSkeleton } from "./Skeletons";

const BAR: Record<string, string> = { green: "#127785", yellow: "#c79a1a", orange: "#d9691f", red: "#d0313f" };

/** Zones ranked by the share of analysed time they spent at High risk or above. */
export function HotspotPanel() {
  const [rows, setRows] = useState<HotspotRow[] | null>(null);
  const [runs, setRuns] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () =>
      fetchHotspots()
        .then((d) => {
          if (!alive) return;
          setRows(d.hotspots);
          setRuns(d.runs_used);
          setError(null);
        })
        .catch(() => alive && setError("The hotspot ranking is unavailable. Check that the backend is running."));
    load();
    const id = window.setInterval(load, 15000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, []);

  if (rows === null && !error) return <HotspotSkeleton />;

  return (
    <Section
      title="Hotspots"
      hint={
        runs > 0
          ? `Based on ${runs} ${runs === 1 ? "analysis" : "analyses"} (clips and live cameras). Ranked by the share of time at High risk or above.`
          : "Ranked by the share of analysed time at High risk or above"
      }
      flush
    >
      {error && <p className="notice notice-warn m-4">{error}</p>}
      {rows && rows.length > 0 && rows.every((r) => r.hot_share === 0) && (
        <p className="px-4 pb-1 pt-2 text-sm font-semibold text-ink sm:px-5">No zone reached High risk in the analysed time.</p>
      )}
      {rows && rows.length > 0 ? (
        <ol className="divide-y divide-line">
          {rows.map((r) => {
            const pct = Math.round(r.hot_share * 100);
            return (
              <li key={r.zone_code} className="grid grid-cols-[1.75rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2 px-4 py-3.5 sm:grid-cols-[1.75rem_minmax(0,1.4fr)_minmax(0,1fr)_5.5rem_9rem] sm:px-5">
                <span className="font-display text-2xl font-bold text-mist">{r.rank}</span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-ink">
                    {r.zone_code} · {r.zone_name}
                  </span>
                  <span className="block text-xs text-mist">{r.recommendation}</span>
                </span>
                <span className="col-span-2 sm:col-span-1">
                  <span className="block h-2 overflow-hidden rounded-full bg-soft" role="img" aria-label={`${pct}% of the time at High risk or above`}>
                    <span className="block h-2 rounded-full" style={{ width: `${Math.max(pct, pct > 0 ? 3 : 0)}%`, background: BAR[r.band] || BAR.green }} />
                  </span>
                </span>
                <span className="col-span-2 flex items-center justify-between gap-3 sm:contents">
                  <span className="text-xs text-mist">
                    <span className="block whitespace-nowrap font-semibold text-ink">{pct}% of time</span>
                    average {Math.round(r.avg_dcrs)}
                  </span>
                  <span className="sm:justify-self-end">
                    <BandBadge band={r.band}>
                      Peak {Math.round(r.peak_dcrs)} · {BAND_NAME[r.band]}
                    </BandBadge>
                  </span>
                </span>
              </li>
            );
          })}
        </ol>
      ) : (
        !error && (
          <Empty title="Not enough history yet">Analyse a clip and zones will be ranked here from their real risk over time.</Empty>
        )
      )}
    </Section>
  );
}
