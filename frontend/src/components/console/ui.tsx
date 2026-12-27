"use client";

import clsx from "clsx";
import { ReactNode } from "react";
import { Icon } from "@/components/console/icons";

export type Band = "green" | "yellow" | "orange" | "red" | string;

/** One source of truth for risk-band colour across the whole console. */
export const BAND_TEXT: Record<string, string> = {
  green: "text-signal-green",
  yellow: "text-signal-yellow",
  orange: "text-signal-orange",
  red: "text-signal-red",
};
export const BAND_BG: Record<string, string> = {
  green: "bg-signal-green",
  yellow: "bg-signal-yellow",
  orange: "bg-signal-orange",
  red: "bg-signal-red",
};
export const BAND_SOFT: Record<string, string> = {
  green: "bg-signal-green/15 text-signal-green border-signal-green/30",
  yellow: "bg-signal-yellow/15 text-signal-yellow border-signal-yellow/30",
  orange: "bg-signal-orange/15 text-signal-orange border-signal-orange/30",
  red: "bg-signal-red/15 text-signal-red border-signal-red/30",
};
export const BAND_NAME: Record<string, string> = {
  green: "Low",
  yellow: "Elevated",
  orange: "High",
  red: "Critical",
  unmonitored: "No data",
};

export function bandOfScore(score: number): Band {
  if (score >= 80) return "red";
  if (score >= 60) return "orange";
  if (score >= 40) return "yellow";
  return "green";
}

export function BandBadge({ band, children }: { band: Band; children?: ReactNode }) {
  return (
    <span
      className={clsx(
        "inline-flex items-center rounded-md border px-2.5 py-0.5 text-xs font-semibold",
        BAND_SOFT[band] || "border-line bg-soft text-mist",
      )}
    >
      {children ?? BAND_NAME[band] ?? band}
    </span>
  );
}

export function Section({
  title,
  hint,
  action,
  children,
  className,
  flush,
}: {
  title: string;
  hint?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  flush?: boolean;
}) {
  return (
    <section className={clsx("panel flex flex-col", className)}>
      <div className="section-head flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h2 className="section-title">{title}</h2>
          {hint && <p className="mt-0.5 text-xs text-mist">{hint}</p>}
        </div>
        {action}
      </div>
      <div className={clsx("min-w-0 flex-1", flush ? "section-flush" : "section-body")}>{children}</div>
    </section>
  );
}

/** CrowdPulse heartbeat line, used by the logo and empty states. */
/** The CrowdPulse C logo (same artwork as the browser tab icon). */
export function BrandLogo({ size = 34 }: { size?: number }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/clear-icon.png" width={size} height={size} alt="" aria-hidden draggable={false} style={{ display: "block", width: size, height: size }} />;
}

export function PulseGlyph({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M2 13h4l2.5-7 4.5 13 3-9 1.5 3H22" />
    </svg>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
      <span className={clsx("empty-mark", /^loading/i.test(title) && "is-loading")} aria-hidden>
        <BrandLogo size={52} />
      </span>
      <div className="text-lg font-bold text-ink">{title}</div>
      {children && <p className="mt-1 max-w-sm text-sm text-mist">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

const KPI_TINT = { 1: "!bg-tint1", 2: "!bg-tint2", 3: "!bg-tint3", 4: "!bg-tint4" };

/** Small progress ring for a 0–100 value. */
function Ring({ percent, className }: { percent: number; className: string }) {
  const r = 22;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 56 56" className={clsx("h-14 w-14 shrink-0 -rotate-90", className)} aria-hidden>
      <circle cx="28" cy="28" r={r} fill="none" stroke="rgb(var(--c-line))" strokeWidth="6" />
      <circle
        cx="28"
        cy="28"
        r={r}
        fill="none"
        stroke="currentColor"
        strokeWidth="6"
        strokeLinecap="round"
        strokeDasharray={`${(Math.min(100, Math.max(0, percent)) / 100) * c} ${c}`}
      />
    </svg>
  );
}

export function Kpi({
  label,
  value,
  sub,
  tone,
  icon,
  ring,
  tint,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  tone?: Band | "accent";
  icon?: string;
  ring?: { percent: number; band: Band };
  tint?: 1 | 2 | 3 | 4;
}) {
  const valueTone = tone === "accent" ? "text-accent" : tone ? BAND_TEXT[tone] : "text-ink";
  return (
    <div className={clsx("panel kpi", tint && KPI_TINT[tint])}>
      <div className="flex items-center justify-between gap-3">
        <span className="kpi-label">{label}</span>
        {!ring && icon && (
          <span className="icon-tile hidden sm:flex">
            <Icon name={icon} size={20} />
          </span>
        )}
      </div>
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <div className={clsx("kpi-value truncate", valueTone)}>{value}</div>
          {sub && <div className="mt-2 truncate text-xs text-mist">{sub}</div>}
        </div>
        {ring && <Ring percent={ring.percent} className={clsx("hidden sm:block", BAND_TEXT[ring.band])} />}
      </div>
    </div>
  );
}
