import clsx from "clsx";
import type { TwinZoneCard } from "@/services/api";
import { BAND_BG, BandBadge, Empty } from "@/components/console/ui";

export function ZoneTable({ zones, selected, onSelect }: { zones: TwinZoneCard[]; selected: string | null; onSelect: (code: string) => void }) {
  if (!zones.length) return <Empty title="No zones yet">Zones appear once the venue has loaded.</Empty>;
  const rows = [...zones].sort((a, b) => a.zone.code.localeCompare(b.zone.code));
  return (
    <ul className="space-y-2.5">
      {rows.map((z) => {
        const band = z.risk.band || "green";
        const none = band === "unmonitored";
        return (
          <li key={z.zone.id}>
            <button type="button" onClick={() => onSelect(z.zone.code)} aria-pressed={selected === z.zone.code} className="zone-row">
              <span className={clsx("zone-tile", BAND_BG[band] || "bg-mist/50")}>{z.zone.code}</span>
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-3">
                  <span className="truncate font-bold text-ink">{z.zone.name}</span>
                  <span className="shrink-0 text-lg font-extrabold text-ink">{none ? "—" : z.risk.dcrs.toFixed(0)}</span>
                </span>
                <span className="my-1.5 block h-1.5 overflow-hidden rounded-full bg-line">
                  <span className={clsx("block h-full rounded-full", BAND_BG[band])} style={{ width: none ? 0 : `${Math.min(100, z.risk.dcrs)}%` }} />
                </span>
                <span className="flex items-center justify-between gap-3 text-xs text-mist">
                  <span>{none ? "No data yet" : `${z.metrics.count.toLocaleString()} people · ${z.metrics.density.toFixed(2)} per m²`}</span>
                  <BandBadge band={band} />
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
