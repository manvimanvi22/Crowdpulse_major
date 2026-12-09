
"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { getApiBase } from "@/services/api";
import type { HealthStatus, Venue } from "@/services/api";
import { logout } from "@/services/auth";
import type { AuthUser } from "@/services/auth";

type Props = {
  health: HealthStatus | null;
  venue: Venue | null;
  loading: boolean;
  error: string | null;
  peakDcrs: number;
  lastUpdated?: number | null;
  user?: AuthUser | null;
  children: ReactNode;
};

const groups = [
  {
    label: "OPERATIONS",
    items: [
      ["Overview", "/", "⌂"],
      ["Detection Proof", "/detection", "◎"],
      ["Live Digital Twin", "/twin", "◇"],
    ],
  },
  {
    label: "SAFETY & PLANNING",
    items: [
      ["Risk & Decisions", "/risk", "⬡"],
      ["Video Upload", "/upload", "↑"],
      ["Camera Network", "/cameras", "▣"],
      ["What-if Simulation", "/simulation", "⌁"],
    ],
  },
  {
    label: "INSIGHTS",
    items: [
      ["Analytics & Hotspots", "/analytics", "▥"],
      ["Incident Reports", "/reports", "▤"],
    ],
  },
  {
    label: "SYSTEM",
    items: [["Settings", "/settings", "⚙"]],
  },
] as const;

export function AppShell({
  health,
  venue,
  loading,
  error,
  peakDcrs,
  lastUpdated,
  user,
  children,
}: Props) {
  const apiOnline =
    !!health &&
    (health.status === "ok" || health.status === "degraded");

  const dbOk = health?.database?.ok === true;

  return (
    <div className="cp-app-shell min-h-screen">
      <aside className="cp-sidebar">
        <Link href="/" className="cp-brand">
          <span className="cp-brand-mark">CP</span>
          <span>
            <strong>CrowdPulse</strong>
            <small>Crowd Intelligence Platform</small>
          </span>
        </Link>

        <nav className="cp-nav" aria-label="Main navigation">
          {groups.map((group) => (
            <div className="cp-nav-group" key={group.label}>
              <p>{group.label}</p>

              {group.items.map(([label, href, icon]) => (
                <Link
                  href={href}
                  key={href}
                  className={`cp-nav-link ${
                    href === "/" ? "is-active" : ""
                  }`}
                >
                  <span aria-hidden="true">{icon}</span>
                  {label}
                </Link>
              ))}
            </div>
          ))}
        </nav>

        <div className="cp-sidebar-user">
          <span className="cp-avatar">
            {(user?.full_name || "O").slice(0, 1).toUpperCase()}
          </span>

          <span className="cp-user-copy">
            <strong>{user?.full_name || "Operator"}</strong>
            <small>
              {user?.role === "admin"
                ? "Administrator"
                : "Safety Operations"}
            </small>
          </span>

          <button
            type="button"
            onClick={() => logout()}
            aria-label="Sign out"
          >
            ↗
          </button>
        </div>
      </aside>

      <div className="cp-app-main">
        <header className="cp-topbar">
          <div className="cp-topbar-title">
            <span className="cp-topbar-kicker">
              OPERATIONS / CONTROL ROOM
            </span>
            <strong>Overview</strong>
          </div>

          <div className="cp-topbar-status">
            <span className="cp-venue-chip">
              ⌖ {venue?.name || "Loading venue…"}
            </span>

            <span className={`cp-live-chip ${apiOnline ? "is-live" : ""}`}>
              <i />
              {apiOnline ? "Live" : "Connecting"}
            </span>

            <span className="cp-api-chip">
              API {apiOnline ? "ONLINE" : "OFFLINE"} · DB{" "}
              {dbOk ? "OK" : "—"}
            </span>
          </div>
        </header>

        <main className="cp-main-content">
          {error && <p className="cp-error-banner">{error}</p>}

          <div className="cp-shell-meta">
            <span>
              {user?.organization || "Venue Control"} ·{" "}
              {user?.unit || "Crowd Decision Support"}
            </span>

            <span>
              {lastUpdated
                ? `Updated ${new Date(
                    lastUpdated * 1000
                  ).toLocaleTimeString()}`
                : loading
                ? "Syncing live data…"
                : getApiBase().replace(/^https?:\/\//, "")}
            </span>
          </div>

          {children}
        </main>
      </div>
    </div>
  );
}
