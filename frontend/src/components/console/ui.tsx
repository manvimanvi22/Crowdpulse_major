"use client";

import clsx from "clsx";
import { ReactNode } from "react";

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
        "inline-flex items-center rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide",
        BAND_SOFT[band] || "border-line bg-soft text-mist",
      )}
    >
      {children ?? band}
    </span>
  );
}

/** The page title lives in the top bar; this strip carries only the description and page actions. */
export function PageHeader({
  description,
  actions,
}: {
  title?: string;
  description?: string;
  actions?: ReactNode;
}) {
  if (!description && !actions) return null;
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      {description ? <p className="max-w-2xl text-sm text-mist">{description}</p> : <span />}
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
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
    <section className={clsx("panel", className)}>
      <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-semibold text-ink">{title}</h2>
          {hint && <p className="mt-0.5 truncate text-xs text-mist">{hint}</p>}
        </div>
        {action}
      </div>
      <div className={flush ? "" : "p-5"}>{children}</div>
    </section>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
      <div className="text-sm font-medium text-ink">{title}</div>
      {children && <p className="mt-1 max-w-sm text-sm text-mist">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Kpi({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  tone?: Band | "accent";
}) {
  const valueTone = tone === "accent" ? "text-accent" : tone ? BAND_TEXT[tone] : "text-ink";
  return (
    <div className="panel px-5 py-4">
      <div className="text-[11px] font-medium uppercase tracking-wider text-mist">{label}</div>
      <div className={clsx("mt-1 font-mono text-2xl font-semibold leading-none tracking-tight", valueTone)}>
        {value}
      </div>
      {sub && <div className="mt-1.5 truncate font-mono text-[11px] text-mist">{sub}</div>}
    </div>
  );
}
