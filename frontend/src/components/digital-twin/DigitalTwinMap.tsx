"use client";

import { TwinZoneCard } from "@/services/api";

const BAND_COLOR: Record<string, string> = {
  green: "rgb(var(--c-green))",
  yellow: "rgb(var(--c-yellow))",
  orange: "rgb(var(--c-orange))",
  red: "rgb(var(--c-red))",
};

export function DigitalTwinMap({
  zones,
  peakZoneCode,
  highlight = true,
  heightClass = "max-h-[480px]",
  selectedCode,
  onSelect,
  showLegend = true,
}: {
  zones: TwinZoneCard[];
  peakZoneCode?: string | null;
  highlight?: boolean;
  heightClass?: string;
  selectedCode?: string | null;
  onSelect?: (code: string) => void;
  showLegend?: boolean;
}) {
  const allPts = zones.flatMap((z) => z.zone.polygon || []);
  const xs = allPts.map((p) => p[0]);
  const ys = allPts.map((p) => p[1]);
  const minX = xs.length ? Math.min(...xs) : 0;
  const maxX = xs.length ? Math.max(...xs) : 120;
  const minY = ys.length ? Math.min(...ys) : 0;
  const maxY = ys.length ? Math.max(...ys) : 55;

  // The drawing takes the venue's own aspect ratio, so the zones fill the card at any width.
  const width = 640;
  const pad = 10;
  const scale = (width - pad * 2) / (maxX - minX || 1);
  const height = Math.round((maxY - minY) * scale + pad * 2) || 360;
  const sx = (x: number) => pad + (x - minX) * scale;
  const sy = (y: number) => pad + (y - minY) * scale;

  const peak =
    peakZoneCode ||
    [...zones].sort((a, b) => b.risk.dcrs - a.risk.dcrs)[0]?.zone.code ||
    null;

  return (
    <div>
      <svg viewBox={`0 0 ${width} ${height}`} className={`${heightClass} h-auto w-full`}>
        <defs>
          <pattern id="twin-grid" width="20" height="20" patternUnits="userSpaceOnUse">
            <path d="M20 0H0V20" fill="none" stroke="rgb(var(--c-line))" strokeWidth="0.6" />
          </pattern>
        </defs>
        <rect width={width} height={height} rx={8} fill="url(#twin-grid)" />

        {zones.map((z) => {
          const pts = z.zone.polygon || [];
          const poly = pts.map((p) => `${sx(p[0])},${sy(p[1])}`).join(" ");
          const band = z.risk.band || "green";
          const color = BAND_COLOR[band] || "rgb(var(--c-mist))";
          const isPeak = highlight && z.zone.code === peak;
          const isSel = selectedCode === z.zone.code;
          const x = sx(pts.reduce((a, p) => a + p[0], 0) / Math.max(pts.length, 1));
          const y = sy(pts.reduce((a, p) => a + p[1], 0) / Math.max(pts.length, 1));

          return (
            <g
              key={z.zone.id}
              className={onSelect ? "cursor-pointer" : undefined}
              onClick={onSelect ? () => onSelect(z.zone.code) : undefined}
              onKeyDown={
                onSelect
                  ? (e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onSelect(z.zone.code);
                      }
                    }
                  : undefined
              }
              role={onSelect ? "button" : undefined}
              tabIndex={onSelect ? 0 : undefined}
              aria-pressed={onSelect ? isSel : undefined}
              aria-label={`Zone ${z.zone.code}, risk ${z.risk.dcrs?.toFixed(0)}`}
            >
              <polygon
                points={poly}
                fill={color}
                fillOpacity={isSel ? 0.38 : band === "orange" || band === "red" ? 0.28 : 0.14}
                stroke={isSel ? "rgb(var(--c-ink))" : color}
                strokeWidth={isSel || isPeak ? 3 : 1.5}
                strokeLinejoin="round"
              />
              <text x={x} y={y - 18} textAnchor="middle" fill="rgb(var(--c-ink))" fontSize={20} fontWeight={600} className="twin-name">
                Zone {z.zone.code}
              </text>
              <text
                x={x}
                y={y + 17}
                textAnchor="middle"
                fill="rgb(var(--c-ink))"
                fontSize={40}
                fontWeight={700}
                className="twin-score font-display"
              >
                {band === "unmonitored" ? "—" : z.risk.dcrs?.toFixed(0)}
              </text>
              <text x={x} y={y + 40} textAnchor="middle" fill="rgb(var(--c-mist))" fontSize={15} className="twin-detail">
                {band === "unmonitored" ? "No data" : `${z.metrics?.count ?? 0} people, ${(z.metrics?.density ?? 0).toFixed(1)}/m²`}
              </text>
            </g>
          );
        })}

        {!zones.length && (
          <text x={width / 2} y={height / 2} textAnchor="middle" fill="rgb(var(--c-mist))" fontSize={16}>
            Waiting for zone data…
          </text>
        )}
      </svg>

      {showLegend && (
        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-mist">
          {(
            [
              ["green", "Low, under 40"],
              ["yellow", "Elevated, 40–59"],
              ["orange", "High, 60–79"],
              ["red", "Critical, 80 and up"],
            ] as const
          ).map(([b, label]) => (
            <li key={b} className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ background: BAND_COLOR[b] }} />
              {label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
