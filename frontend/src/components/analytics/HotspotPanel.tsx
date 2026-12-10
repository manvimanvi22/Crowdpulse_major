"use client";

import { useEffect, useState } from "react";
import { fetchHotspots, HotspotRow } from "@/services/api";
import { BandBadge, Empty, Section } from "@/components/console/ui";

/** Zones ranked by how often and how badly they run hot. */
export function HotspotPanel() {
  const [rows, setRows] = useState<HotspotRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () =>
      fetchHotspots()
        .then((d) => {
          if (!alive) return;
          setRows(d.hotspots);
          setError(null);
        })
        .catch(() => alive && setError("Hotspot ranking is unavailable. Check that the backend is running."));
    load();
    const id = window.setInterval(load, 10000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, []);

  return (
    <Section title="Hotspots" hint="Zones ranked by current and historical risk" flush>
      {error && <p className="notice notice-warn m-4">{error}</p>}
      {rows && rows.length > 0 ? (
        <ol className="divide-y divide-line">
          {rows.map((r) => (
            <li key={r.zone_code} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5 sm:px-5">
              <span className="w-6 font-display text-2xl font-bold text-mist">{r.rank}</span>
              <span className="min-w-0 flex-1 basis-40">
                <span className="block text-sm font-semibold text-ink">
                  {r.zone_code} · {r.zone_name}
                </span>
                <span className="block text-xs text-mist">{r.recommendation}</span>
              </span>
              <span className="text-xs text-mist">{Number(r.current_density ?? 0).toFixed(2)}/m²</span>
              <BandBadge band={r.band}>Score {Number(r.current_dcrs ?? 0).toFixed(0)}</BandBadge>
            </li>
          ))}
        </ol>
      ) : (
        !error && <Empty title={rows ? "No hotspots yet" : "Loading hotspots…"} />
      )}
    </Section>
  );
}
