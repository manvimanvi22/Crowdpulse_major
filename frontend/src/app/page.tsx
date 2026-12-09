
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { DigitalTwinMap } from "@/components/digital-twin/DigitalTwinMap";
import { RiskCards } from "@/components/risk/RiskCards";
import { DecisionQueue } from "@/components/risk/DecisionQueue";
import { WhatIfPanel } from "@/components/simulation/WhatIfPanel";
import { TrendChart } from "@/components/analytics/TrendChart";
import { ReportPanel } from "@/components/reports/ReportPanel";
import { CameraStrip } from "@/components/cameras/CameraStrip";
import { VideoUploadPanel } from "@/components/cameras/VideoUploadPanel";
import { DetectionProofPlayer } from "@/components/cameras/DetectionProofPlayer";

import {
  ApiError,
  fetchDemoVenue,
  fetchDetections,
  fetchHealth,
  fetchTwinSnapshot,
  fetchVideos,
  HealthStatus,
  TwinSnapshot,
  Venue,
} from "@/services/api";

import { AuthUser, fetchMe, getToken } from "@/services/auth";

type DetectionProof = {
  videoId: string;
  annotatedUrl: string;
  previewUrl?: string | null;
  maxCount?: number | null;
  uniqueTracks?: number | null;
  filename?: string | null;
};

function MetricCard({
  label,
  value,
  description,
  accent = "text-ink",
  icon,
}: {
  label: string;
  value: string;
  description: string;
  accent?: string;
  icon: string;
}) {
  return (
    <div className="panel group relative overflow-hidden p-5 transition-all duration-300 hover:-translate-y-1 hover:border-accent/40">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.14em] text-mist">
            {label}
          </p>
          <p className={`mt-3 font-mono text-3xl font-semibold tracking-tight ${accent}`}>
            {value}
          </p>
          <p className="mt-2 text-xs text-mist">{description}</p>
        </div>

        <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-soft text-lg text-accent">
          {icon}
        </div>
      </div>

      <div className="absolute bottom-0 left-0 h-[2px] w-0 bg-accent transition-all duration-300 group-hover:w-full" />
    </div>
  );
}

function SectionHeading({
  eyebrow,
  title,
  description,
  right,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  right?: React.ReactNode;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        {eyebrow && (
          <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-accent">
            {eyebrow}
          </p>
        )}
        <h2 className="text-base font-semibold tracking-tight text-ink md:text-lg">
          {title}
        </h2>
        {description && (
          <p className="mt-1 text-xs text-mist">{description}</p>
        )}
      </div>
      {right}
    </div>
  );
}

export default function HomePage() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [snap, setSnap] = useState<TwinSnapshot | null>(null);
  const [venue, setVenue] = useState<Venue | null>(null);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [mapFlash, setMapFlash] = useState(false);
  const [pollMs, setPollMs] = useState(5000);
  const [proof, setProof] = useState<DetectionProof | null>(null);

  // Authentication — preserved from the original implementation.
  useEffect(() => {
    let alive = true;

    const goLogin = () => {
      window.location.replace("/login");
    };

    const boot = async () => {
      if (!getToken()) {
        goLogin();
        return;
      }

      try {
        const me = await fetchMe();
        if (!alive) return;

        setUser(me);
        setAuthChecked(true);
      } catch {
        if (alive) goLogin();
      }
    };

    boot();

    return () => {
      alive = false;
    };
  }, []);

  // Digital Twin refresh — original API integration retained.
  const refreshTwin = useCallback(async () => {
    const t = await fetchTwinSnapshot();
    setSnap(t);
    return t;
  }, []);

  // Backend health, venue and snapshot polling.
  useEffect(() => {
    if (!authChecked || !user) return;

    let alive = true;

    const load = async () => {
      try {
        const [h, v, t] = await Promise.all([
          fetchHealth(),
          fetchDemoVenue(),
          fetchTwinSnapshot(),
        ]);

        if (!alive) return;

        setHealth(h);
        setVenue(v);
        setSnap(t);
        setError(null);
      } catch (e) {
        if (!alive) return;

        const msg =
          e instanceof ApiError
            ? e.message
            : "Failed to load CrowdPulse console";

        setError(msg);
      } finally {
        if (alive) setLoading(false);
      }
    };

    load();

    const id = setInterval(load, pollMs);

    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [authChecked, user, pollMs]);

  // Preserve the faster refresh after video processing.
  const onTwinInvalidate = useCallback(
    async (hint?: TwinSnapshot | null) => {
      try {
        if (hint?.zones?.length) {
          setSnap(hint);
        } else {
          await refreshTwin();
        }

        setMapFlash(true);
        setPollMs(2000);

        window.setTimeout(() => setMapFlash(false), 1600);
        window.setTimeout(() => setPollMs(5000), 20000);

        setError(null);
      } catch (e) {
        const msg =
          e instanceof ApiError ? e.message : "Twin refresh failed";

        setError(msg);
      }
    },
    [refreshTwin],
  );

  const onDetectionReady = useCallback((next: DetectionProof) => {
    setProof(next);
  }, []);

  // Restore latest annotated CCTV proof after refresh.
  useEffect(() => {
    if (!authChecked || !user) return;

    let alive = true;

    (async () => {
      try {
        const vids = await fetchVideos();

        for (const v of vids.slice(0, 12)) {
          try {
            const d = await fetchDetections(v.id);

            const ann =
              d.annotated_url ||
              (d.summary?.annotated_url as string | undefined) ||
              null;

            if (!ann) continue;

            const prev =
              d.preview_url ||
              (d.summary?.preview_url as string | undefined) ||
              `/api/v1/videos/${v.id}/preview`;

            if (!alive) return;

            setProof({
              videoId: v.id,
              annotatedUrl: ann,
              previewUrl: prev,
              maxCount: (d.summary?.max_count as number) ?? null,
              uniqueTracks: (d.summary?.unique_tracks as number) ?? null,
              filename: v.original_filename,
            });

            return;
          } catch {
            // Try the next video.
          }
        }
      } catch {
        // No previous detection available.
      }
    })();

    return () => {
      alive = false;
    };
  }, [authChecked, user]);

  // Risk calculations — original logic retained.
  const maxRisk = useMemo(() => {
    if (!snap?.zones?.length) return 0;

    return Math.max(...snap.zones.map((z) => z.risk.dcrs));
  }, [snap]);

  const peakZone = useMemo(() => {
    if (!snap?.zones?.length) return null;

    return (
      [...snap.zones].sort(
        (a, b) => b.risk.dcrs - a.risk.dcrs,
      )[0]?.zone.code ?? null
    );
  }, [snap]);

  const bandSummary = useMemo(() => {
    const counts = {
      green: 0,
      yellow: 0,
      orange: 0,
      red: 0,
    };

    for (const z of snap?.zones || []) {
      const b = z.risk.band;

      if (b in counts) {
        counts[b as keyof typeof counts] += 1;
      }
    }

    return counts;
  }, [snap]);

  const peopleDetected = useMemo(() => {
    return (snap?.zones ?? []).reduce(
      (total, zone) =>
        total + Number(zone.metrics?.count ?? 0),
      0,
    );
  }, [snap]);

  const openAlerts = useMemo(() => {
    return (snap?.alerts ?? []).length;
  }, [snap]);

  const cameras = venue?.cameras ?? [];
  const zones = snap?.zones ?? [];

  const exits = useMemo(
    () =>
      Array.from(
        new Set(
          (venue?.zones ?? []).flatMap((z) => z.exits || []),
        ),
      ),
    [venue],
  );

  const zoneCodes = useMemo(
    () => (venue?.zones ?? []).map((z) => z.code),
    [venue],
  );

  const apiOnline =
    !!health &&
    (health.status === "ok" || health.status === "degraded");

  if (!authChecked || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-base text-sm text-mist">
        Checking control-room session…
      </div>
    );
  }

  return (
    <AppShell
      health={health}
      venue={venue}
      loading={loading}
      error={error}
      peakDcrs={maxRisk}
      lastUpdated={snap?.generated_at ?? null}
      user={user}
    >
      <div className="space-y-7 pb-8">

        {/* Dashboard heading */}
        <section className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-accent">
              CROWD INTELLIGENCE / CONTROL ROOM
            </p>

            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink md:text-3xl">
              {venue?.name || "Venue Overview"}
            </h1>

            <p className="mt-2 max-w-xl text-sm text-mist">
              Real-time crowd monitoring, explainable risk intelligence
              and operational decision support.
            </p>
          </div>

          <div className="flex items-center gap-2 rounded-xl border border-line bg-soft/60 px-3 py-2">
            <span
              className={`h-2 w-2 rounded-full ${
                apiOnline ? "live-dot" : "bg-signal-orange"
              }`}
            />
            <span className="text-xs font-medium text-ink">
              {apiOnline ? "System connected" : "Connection unavailable"}
            </span>
          </div>
        </section>

        {error && (
          <div className="rounded-xl border border-signal-orange/40 bg-signal-orange/10 px-4 py-3 text-sm text-signal-orange">
            {error}
          </div>
        )}

        {/* KPI cards */}
        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard
            label="People detected"
            value={loading && !snap ? "—" : peopleDetected.toLocaleString()}
            description="Across monitored venue zones"
            icon="◎"
            accent="text-accent"
          />

          <MetricCard
            label="Peak DCRS"
            value={loading && !snap ? "—" : maxRisk.toFixed(1)}
            description={
              peakZone
                ? `Highest risk · Zone ${peakZone}`
                : "Awaiting risk assessment"
            }
            icon="◈"
            accent={
              maxRisk >= 60
                ? "text-signal-orange"
                : "text-ink"
            }
          />

          <MetricCard
            label="Open alerts"
            value={String(openAlerts)}
            description="Alerts requiring operator review"
            icon="⚑"
            accent={
              openAlerts > 0
                ? "text-signal-orange"
                : "text-ink"
            }
          />

          <MetricCard
            label="Zones monitored"
            value={String(venue?.zones?.length ?? 0)}
            description={`${cameras.length} registered cameras`}
            icon="⌖"
          />
        </section>

        {/* Detection workspace */}
        <section>
          <SectionHeading
            eyebrow="Computer vision"
            title="Detection workspace"
            description="Latest annotated CCTV evidence and person tracking"
            right={
              <span className="chip">
                {proof ? "Detection available" : "Waiting for video"}
              </span>
            }
          />

          <DetectionProofPlayer
            videoId={proof?.videoId}
            annotatedUrl={proof?.annotatedUrl}
            previewUrl={proof?.previewUrl}
            maxCount={proof?.maxCount}
            uniqueTracks={proof?.uniqueTracks}
            filename={proof?.filename}
          />
        </section>

        {/* Main workspace: digital twin beside risk intelligence */}
        <section className="cp-workspace-grid">
          <div className="cp-workspace-primary">
            <div className={`panel relative overflow-hidden p-4 md:p-5 ${mapFlash ? "ring-2 ring-accent/60 map-flash-ring" : ""}`}>
              <SectionHeading
                eyebrow="Spatial intelligence"
                title="Live venue digital twin"
                description="Zone-level crowd density and dynamic risk distribution"
                right={<span className="chip">{zones.length} zones</span>}
              />
              {loading && !snap ? (
                <div className="flex h-[380px] items-center justify-center text-sm text-mist">Loading venue twin from API…</div>
              ) : (
                <DigitalTwinMap zones={zones} peakZoneCode={peakZone} />
              )}
              <div className="mt-4 flex flex-wrap gap-4 border-t border-line pt-4 text-xs text-mist">
                <span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-signal-green" />Green {bandSummary.green}</span>
                <span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-signal-yellow" />Yellow {bandSummary.yellow}</span>
                <span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-signal-orange" />Orange {bandSummary.orange}</span>
                <span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-signal-red" />Red {bandSummary.red}</span>
              </div>
            </div>
          </div>

          <aside className="cp-workspace-secondary">
            <div>
              <SectionHeading title="Explainable risk" description="Highest-risk zones and contributing factors" />
              <RiskCards zones={zones} />
            </div>
            <div>
              <SectionHeading title="Operator decision queue" description="Review and respond to recommended actions" />
              <DecisionQueue
                alerts={snap?.alerts ?? []}
                onAcked={(alert) => {
                  setSnap((prev) => {
                    if (!prev) return prev;
                    return { ...prev, alerts: prev.alerts.map((a) => a.id === alert.id ? alert : a) };
                  });
                }}
              />
            </div>
          </aside>
        </section>

        {/* Supporting operational tools use a balanced grid instead of one tall side column. */}
        <section className="cp-support-grid">
          <div className="cp-support-card">
            <SectionHeading title="Crowd analytics" description="Historical density and risk trends" />
            <TrendChart />
          </div>
          <div className="cp-support-card">
            <SectionHeading title="Camera network" description="Registered venue camera feeds" />
            <CameraStrip cameras={cameras} />
          </div>
          <div className="cp-support-card">
            <SectionHeading title="Process CCTV footage" description="Upload and analyse a new video" />
            <VideoUploadPanel
              onTwinInvalidate={onTwinInvalidate}
              onDetectionReady={(info) => onDetectionReady({
                videoId: info.videoId,
                annotatedUrl: info.annotatedUrl,
                previewUrl: info.previewUrl,
                maxCount: info.maxCount,
                uniqueTracks: info.uniqueTracks,
                filename: info.filename,
              })}
            />
          </div>
          <div className="cp-support-card">
            <SectionHeading title="What-if simulation" description="Evaluate alternative crowd-control decisions" />
            <WhatIfPanel exits={exits} zoneCodes={zoneCodes} />
          </div>
          <div className="cp-support-card cp-report-card">
            <SectionHeading title="Incident report" description="Generate venue monitoring reports" />
            <ReportPanel venueName={venue?.name} />
          </div>
        </section>

        <footer className="border-t border-line pt-4 text-center text-[11px] text-mist">
          CrowdPulse · Intelligent Crowd Analytics and Decision Support
          System · Signed in as {user.full_name}
        </footer>
      </div>
    </AppShell>
  );
}
