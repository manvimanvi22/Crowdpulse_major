"use client";

import { TwinZoneCard } from "@/services/api";

const BAND_COLOR: Record<string, string> = {
  green: "rgb(var(--c-green))",
  yellow: "rgb(var(--c-yellow))",
  orange: "rgb(var(--c-orange))",
  red: "rgb(var(--c-red))",
};

const BAND_LABEL: Record<string, string> = {
  green: "G",
  yellow: "Y",
  orange: "O",
  red: "R",
};

export function DigitalTwinMap({
  zones,
  peakZoneCode,
  highlight = true,
  heightClass = "h-[380px]",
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
  const width = 640;
  const height = 360;
  const pad = 28;

  const allPts = zones.flatMap((z) => z.zone.polygon || []);
  const xs = allPts.map((p) => p[0]);
  const ys = allPts.map((p) => p[1]);
  const minX = Math.min(...xs, 0);
  const maxX = Math.max(...xs, 120);
  const minY = Math.min(...ys, 0);
  const maxY = Math.max(...ys, 55);

  const sx = (x: number) => pad + ((x - minX) / (maxX - minX || 1)) * (width - pad * 2);
  const sy = (y: number) => pad + ((y - minY) / (maxY - minY || 1)) * (height - pad * 2);

  const peak =
    peakZoneCode ||
    [...zones].sort((a, b) => b.risk.dcrs - a.risk.dcrs)[0]?.zone.code ||
    null;

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${width} ${height}`} className={`${heightClass} w-full`}>
        <defs>
          <filter id="glow">
            <feGaussianBlur stdDeviation="2.5" result="coloredBlur" />
            <feMerge>
              <feMergeNode in="coloredBlur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <filter id="hotGlow">
            <feGaussianBlur stdDeviation="4" result="coloredBlur" />
            <feMerge>
              <feMergeNode in="coloredBlur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* floor grid */}
        <rect x={0} y={0} width={width} height={height} fill="transparent" />

        {zones.map((z) => {
          const poly = (z.zone.polygon || []).map((p) => `${sx(p[0])},${sy(p[1])}`).join(" ");
          const band = z.risk.band || "green";
          const color = BAND_COLOR[band] || "rgb(var(--c-mist))";
          const isPeak = highlight && z.zone.code === peak;
          const isHot = band === "orange" || band === "red";
          const cx =
            (z.zone.polygon || []).reduce((a, p) => a + p[0], 0) /
            Math.max((z.zone.polygon || []).length, 1);
          const cy =
            (z.zone.polygon || []).reduce((a, p) => a + p[1], 0) /
            Math.max((z.zone.polygon || []).length, 1);

          return (
            <g
              key={z.zone.id}
              className={`transition-all duration-700 ${onSelect ? "cursor-pointer" : ""}`}
              onClick={onSelect ? () => onSelect(z.zone.code) : undefined}
              onKeyDown={onSelect ? (e) => (e.key === "Enter" || e.key === " ") && onSelect(z.zone.code) : undefined}
              role={onSelect ? "button" : undefined}
              tabIndex={onSelect ? 0 : undefined}
              aria-label={onSelect ? `Zone ${z.zone.code}, risk ${z.risk.dcrs?.toFixed(0)}` : undefined}
            >
              <polygon
                points={poly}
                fill={color}
                fillOpacity={selectedCode === z.zone.code ? 0.55 : isHot ? 0.4 : 0.26}
                stroke={color}
                strokeWidth={selectedCode === z.zone.code ? 4 : isPeak ? 3 : 1.6}
                strokeDasharray={selectedCode && selectedCode !== z.zone.code ? "0" : undefined}
              />
              {/* DCRS badge */}
              <rect
                x={sx(cx) - 58}
                y={sy(cy) - 24}
                width={116}
                height={58}
                rx={6}
                fill="rgb(var(--c-panel))"
                stroke={color}
                strokeWidth={1.2}
              />
              <text
                x={sx(cx)}
                y={sy(cy) - 4}
                textAnchor="middle"
                fill="rgb(var(--c-ink))"
                fontSize={13}
                fontFamily="ui-monospace, monospace"
                fontWeight={600}
              >
                {z.zone.code} · {BAND_LABEL[band] || "?"}
              </text>
              <text
                x={sx(cx)}
                y={sy(cy) + 12}
                textAnchor="middle"
                fill={color}
                fontSize={14}
                fontFamily="ui-monospace, monospace"
                fontWeight={700}
              >
                {z.risk.dcrs?.toFixed(0)}
              </text>
              <text
                x={sx(cx)}
                y={sy(cy) + 26}
                textAnchor="middle"
                fill="rgb(var(--c-mist))"
                fontSize={9.5}
                fontFamily="ui-monospace, monospace"
              >
               {z.metrics?.count ?? 0} ppl · {(z.metrics?.density ?? 0).toFixed(1)}/m²
              </text>
            </g>
          );
        })}

        {!zones.length && (
          <text x={width / 2} y={height / 2} textAnchor="middle" fill="rgb(var(--c-mist))" fontSize={14}>
            Waiting for twin snapshot…
          </text>
        )}
      </svg>

      {showLegend && <div className="absolute bottom-2 left-2 flex flex-wrap gap-2 rounded border border-line bg-panel/95 px-2 py-1 font-mono text-[10px] text-mist shadow-sm">
        {(["green", "yellow", "orange", "red"] as const).map((b) => (
          <span key={b} className="inline-flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: BAND_COLOR[b] }} />
            {b.toUpperCase()}
          </span>
        ))}
        {peak && <span className="text-ink/75">· peak {peak}</span>}
      </div>}
    </div>
  );
}
