import clsx from "clsx";
import type { TwinZoneCard } from "@/services/api";
import { BAND_BG, BandBadge, Empty } from "@/components/console/ui";

export function ZoneTable({ zones, selected, onSelect }: { zones: TwinZoneCard[]; selected: string | null; onSelect: (code: string) => void }) {
  if (!zones.length) return <Empty title="No zones yet">Zones appear once the venue has loaded.</Empty>;
  const rows = [...zones].sort((a, b) => a.zone.code.localeCompare(b.zone.code));
  return (
    <div className="overflow-x-auto">
      <table className="data-table">
        <thead>
          <tr>
            <th>Zone</th>
            <th className="!text-right">People</th>
            <th className="hidden !text-right sm:table-cell">Per m²</th>
            <th className="hidden md:table-cell">Risk score</th>
            <th>Level</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((z) => {
            const band = z.risk.band || "green";
            const none = band === "unmonitored";
            return (
              <tr key={z.zone.id} className={clsx(selected === z.zone.code && "bg-soft")}>
                <td className="!whitespace-normal">
                  <button type="button" onClick={() => onSelect(z.zone.code)} aria-pressed={selected === z.zone.code} className="text-left font-semibold text-ink hover:text-accent">
                    {z.zone.code} · {z.zone.name}
                  </button>
                </td>
                <td className="text-right">{none ? "—" : z.metrics.count.toLocaleString()}</td>
                <td className="hidden text-right sm:table-cell">{none ? "—" : z.metrics.density.toFixed(2)}</td>
                <td className="hidden w-[34%] md:table-cell">
                  <span className="flex items-center gap-3">
                    <span className="h-2 flex-1 overflow-hidden rounded-full bg-line">
                      <span className={clsx("block h-full rounded-full", BAND_BG[band])} style={{ width: none ? 0 : `${Math.min(100, z.risk.dcrs)}%` }} />
                    </span>
                    <span className="w-7 text-right font-semibold">{none ? "—" : z.risk.dcrs.toFixed(0)}</span>
                  </span>
                </td>
                <td>
                  <BandBadge band={band} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
