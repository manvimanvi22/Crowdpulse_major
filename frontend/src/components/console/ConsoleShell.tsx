"use client";

import clsx from "clsx";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon } from "@/components/console/icons";
import { useConsole } from "@/components/console/ConsoleProvider";
import { NAV_GROUPS, findNav } from "@/components/console/nav";
import { BAND_SOFT, BAND_TEXT, bandOfScore, PulseGlyph } from "@/components/console/ui";
import { UserMenu, useOutside } from "@/components/console/UserMenu";
import { useUploadJob } from "@/services/uploadJob";

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
};

function useAgo(ts: number | null) {
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);
  if (!ts) return null;
  return Math.max(0, Math.round((Date.now() - ts) / 1000));
}

function Brand({ collapsed }: { collapsed: boolean }) {
  return (
    <div className={clsx("flex items-center gap-3 px-4 py-4", collapsed && "justify-center px-2")}>
      <div className="brand-mark" aria-hidden>
        <PulseGlyph />
      </div>
      {!collapsed && (
        <div className="min-w-0 leading-tight">
          <div className="brand-name">Crowd<span>Pulse</span></div>
          <div className="truncate text-xs text-mist">Crowd safety intelligence</div>
        </div>
      )}
    </div>
  );
}

function JobChip({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const job = useUploadJob();
  if (pathname === "/upload" || !(job.busy || job.unseen)) return null;
  return (
    <div className="px-3 pb-3">
      <Link
        href="/upload"
        onClick={onNavigate}
        title={job.busy ? "Analysing your clip" : "Analysis finished. Open Video Upload"}
        className={clsx(
          "flex items-center gap-2 rounded-lg border border-accent/30 bg-accent/10 px-3 py-2 text-xs font-semibold text-accent",
          collapsed && "justify-center px-0",
        )}
        aria-live="polite"
      >
        <span className={clsx("inline-block h-2 w-2 shrink-0 rounded-full bg-accent", job.busy && "animate-pulse")} />
        {!collapsed && <span className="truncate">{job.busy ? "Analysing your clip…" : "Analysis finished. Open Video Upload"}</span>}
      </Link>
    </div>
  );
}

function NavList({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const { openAlerts } = useConsole();
  const current = findNav(pathname)?.item.href;
  return (
    <nav className="flex-1 overflow-y-auto px-3 pb-3" aria-label="Primary">
      {NAV_GROUPS.map((g) => (
        <div key={g.label} className="mt-5 first:mt-2">
          {!collapsed ? (
            <div className="nav-group-label">{g.label}</div>
          ) : (
            <div className="mx-2 mb-2 border-t border-line" />
          )}
          <div className="space-y-0.5">
            {g.items.map((n) => (
              <Link
                key={n.href}
                href={n.href}
                onClick={onNavigate}
                title={collapsed ? n.label : undefined}
                aria-label={collapsed ? n.label : undefined}
                aria-current={current === n.href ? "page" : undefined}
                className={clsx("nav-link", collapsed && "justify-center px-0")}
              >
                <span className="nav-icon">
                  <Icon name={n.icon} size={17} />
                </span>
                {!collapsed && <span className="flex-1 truncate">{n.label}</span>}
                {n.href === "/risk" && openAlerts > 0 && !collapsed && (
                  <span className="rounded-full bg-signal-red px-1.5 py-0.5 text-xs font-semibold text-white">
                    {openAlerts}
                  </span>
                )}
              </Link>
            ))}
          </div>
        </div>
      ))}
    </nav>
  );
}

/** The venue's highest live risk score, shown beside every page title. */
function RiskRing() {
  const { maxRisk, peakZone, snap } = useConsole();
  const none = !snap || snap.zones.every((z) => z.risk.band === "unmonitored");
  const c = 2 * Math.PI * 26;
  return (
    <Link href="/risk" className="risk-ring" title={none ? "No live scores" : `Highest risk: zone ${peakZone}`}>
      <svg viewBox="0 0 64 64" className={clsx("-rotate-90", none ? "text-mist" : BAND_TEXT[bandOfScore(maxRisk)])} aria-hidden>
        <circle cx="32" cy="32" r="26" fill="none" stroke="rgb(var(--c-line))" strokeWidth="7" />
        {!none && <circle cx="32" cy="32" r="26" fill="none" stroke="currentColor" strokeWidth="7" strokeLinecap="round" strokeDasharray={`${(Math.min(100, maxRisk) / 100) * c} ${c}`} />}
      </svg>
      <span>{none ? "—" : maxRisk.toFixed(0)}</span>
    </Link>
  );
}

function Notifications() {
  const { snap, openAlerts } = useConsole();
  const [open, setOpen] = useState(false);
  const ref = useOutside<HTMLDivElement>(() => setOpen(false));
  const pending = (snap?.alerts || []).filter((a) =>
    (a.actions || []).some((x) => (x.status || "pending").toLowerCase() === "pending"),
  );
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={`Notifications${openAlerts ? `, ${openAlerts} open` : ""}`}
        aria-expanded={open}
        className="btn-ghost relative h-9 w-9 !px-0"
      >
        <Icon name="bell" size={16} />
        {openAlerts > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-signal-red px-1 text-[11px] font-semibold text-white">
            {openAlerts}
          </span>
        )}
      </button>
      {open && (
        <div className="menu-pop fixed inset-x-3 top-16 z-40 p-1.5 sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-80">
          <div className="px-3 py-2 text-xs font-semibold text-mist">Open alerts</div>
          {pending.length === 0 ? (
            <p className="px-3 pb-3 text-sm text-mist">No alerts awaiting a decision.</p>
          ) : (
            <ul className="max-h-72 overflow-y-auto">
              {pending.slice(0, 8).map((a) => (
                <li key={a.id}>
                  <Link
                    href="/risk"
                    onClick={() => setOpen(false)}
                    className="flex items-start gap-3 rounded-md px-3 py-2 hover:bg-soft"
                  >
                    <span className={clsx("mt-0.5 rounded-md border px-1.5 py-0.5 text-xs font-semibold", BAND_SOFT[a.band || bandOfScore(a.dcrs)])}>
                      {a.zone_code}
                    </span>
                    <span className="min-w-0 text-sm text-ink">
                      <span className="block truncate">{a.actions?.[0]?.title || "Review zone"}</span>
                      <span className="text-xs text-mist">Score {a.dcrs?.toFixed(0)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

export function ConsoleShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user, venue, health, error, lastSync } = useConsole();
  const ago = useAgo(lastSync);
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);
  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem("cp-nav-collapsed") === "1");
    } catch {
      /* ignore */
    }
  }, []);
  useEffect(() => setDrawer(false), [pathname]);

  const toggleCollapse = () => {
    setCollapsed((c) => {
      try {
        localStorage.setItem("cp-nav-collapsed", c ? "0" : "1");
      } catch {
        /* ignore */
      }
      return !c;
    });
  };

  const found = findNav(pathname);
  const apiOk = !!health && (health.status === "ok" || health.status === "degraded");

  const stale = ago !== null && ago > 20;
  const live = apiOk && !stale && !error;

  return (
    <div className="cp-console md:flex">
      {/* ── desktop sidebar ── */}
      <aside
        className={clsx(
          "nav-rail z-40 hidden shrink-0 flex-col transition-[width] duration-200 md:sticky md:top-0 md:flex md:h-screen",
          collapsed ? "w-[72px]" : "w-64",
        )}
      >
        <Brand collapsed={collapsed} />
        <NavList collapsed={collapsed} />
        <JobChip collapsed={collapsed} />
        <div className="space-y-2 border-t border-line p-3">
          <button
            type="button"
            onClick={toggleCollapse}
            className={clsx("btn-ghost flex w-full items-center gap-2", collapsed ? "justify-center" : "justify-start")}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            <Icon name="collapse" size={15} />
            {!collapsed && <span>Collapse</span>}
          </button>
          <UserMenu user={user} variant="card" collapsed={collapsed} />
        </div>
      </aside>

      {/* ── mobile drawer ── */}
      {drawer && (
        <div className="fixed inset-0 z-50 md:hidden">
          <button type="button" aria-label="Close menu" className="absolute inset-0 bg-black/60" onClick={() => setDrawer(false)} />
          <aside className="nav-rail absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col">
            <div className="flex items-center justify-between pr-3">
              <Brand collapsed={false} />
              <button type="button" onClick={() => setDrawer(false)} className="btn-ghost !px-2" aria-label="Close menu">
                <Icon name="close" size={16} />
              </button>
            </div>
            <NavList collapsed={false} onNavigate={() => setDrawer(false)} />
            <JobChip collapsed={false} onNavigate={() => setDrawer(false)} />
            <div className="border-t border-line p-3">
              <UserMenu user={user} variant="card" />
            </div>
          </aside>
        </div>
      )}

      <div className="sheet min-w-0 flex-1">
        {/* ── header ── */}
        <header className="topbar sticky top-0 z-30">
          <div className="flex items-center gap-2 px-4 py-2.5 md:gap-3 md:px-6">
            <button type="button" onClick={() => setDrawer(true)} className="btn-ghost !px-2 md:hidden" aria-label="Open menu">
              <Icon name="menu" size={18} />
            </button>

            <RiskRing />
            <div className="min-w-0 flex-1">
              <h1 className="page-title truncate">
                {pathname === "/" ? `${greeting()}, ${user.full_name.split(" ")[0]}` : found?.item.title || "CrowdPulse"}
              </h1>
              <p className="hidden truncate text-sm text-mist lg:block">
                {pathname === "/" ? [venue?.name, venue?.location].filter(Boolean).join(", ") : found?.item.description}
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <span className="chip !hidden xl:!inline-flex" title="Active venue">
                <Icon name="pin" size={13} />
                <span className="max-w-[200px] truncate">{venue?.name || "Loading venue…"}</span>
              </span>
              <span
                className="chip"
                title={live ? "Receiving live data" : "Data is stale or the backend is unreachable"}
              >
                <span className={clsx("h-2 w-2 rounded-full", live ? "bg-signal-green" : "bg-signal-orange")} />
                {live ? "Live" : ago === null ? "Connecting" : "Stale"}
              </span>
              <Notifications />
              <div className="hidden sm:block">
                <UserMenu user={user} variant="avatar" />
              </div>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1520px] px-4 py-5 md:px-6 md:py-6">
          {error && (
            <p className="notice notice-warn mb-4" role="alert">
              {error}
            </p>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
