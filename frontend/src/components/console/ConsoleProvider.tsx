"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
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

export type DetectionProof = {
  videoId: string;
  annotatedUrl: string;
  previewUrl?: string | null;
  maxCount?: number | null;
  uniqueTracks?: number | null;
  filename?: string | null;
  backend?: string | null;
};

type Bands = { green: number; yellow: number; orange: number; red: number };

type ConsoleState = {
  user: AuthUser;
  snap: TwinSnapshot | null;
  venue: Venue | null;
  health: HealthStatus | null;
  error: string | null;
  loading: boolean;
  lastSync: number | null;
  mapFlash: boolean;
  proof: DetectionProof | null;
  maxRisk: number;
  peakZone: string | null;
  bands: Bands;
  peopleInView: number;
  openAlerts: number;
  onTwinInvalidate: (hint?: TwinSnapshot | null) => Promise<void>;
  onDetectionReady: (p: DetectionProof) => void;
  onAlertAcked: (alert: TwinSnapshot["alerts"][number]) => void;
  onVenueSaved: (venue: Venue) => void;
  onProfileSaved: (user: AuthUser) => void;
};

/** The API can return null numbers for a zone that has not been analysed yet; show them as 0 instead of crashing. */
function cleanSnap(t: TwinSnapshot): TwinSnapshot {
  const fix = <T extends object>(o: T | null | undefined): T => {
    const r = { ...(o || {}) } as Record<string, unknown>;
    for (const k of Object.keys(r)) if (r[k] === null) r[k] = 0;
    return r as T;
  };
  return {
    ...t,
    zones: (t.zones || []).map((z) => ({ ...z, risk: fix(z.risk), metrics: fix(z.metrics) })),
    alerts: (t.alerts || []).map((a) => ({ ...a, dcrs: a.dcrs ?? 0 })),
  };
}

const Ctx = createContext<ConsoleState | null>(null);

export function useConsole(): ConsoleState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useConsole must be used inside ConsoleProvider");
  return v;
}

export function ConsoleProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [snap, setSnap] = useState<TwinSnapshot | null>(null);
  const [venue, setVenue] = useState<Venue | null>(null);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [lastSync, setLastSync] = useState<number | null>(null);
  const [mapFlash, setMapFlash] = useState(false);
  const [pollMs, setPollMs] = useState(5000);
  const [proof, setProof] = useState<DetectionProof | null>(null);

  // ── auth gate ──
  useEffect(() => {
    let alive = true;
    const goLogin = () => window.location.replace("/login"); // hard redirect avoids a stuck "checking" screen
    (async () => {
      if (!getToken()) return goLogin();
      try {
        const me = await fetchMe();
        if (alive) setUser(me);
      } catch {
        if (alive) goLogin();
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  // ── polling ──
  useEffect(() => {
    if (!user) return;
    let alive = true;
    const load = async () => {
      try {
        const [h, v, t] = await Promise.all([fetchHealth(), fetchDemoVenue(), fetchTwinSnapshot()]);
        if (!alive) return;
        setHealth(h);
        setVenue(v);
        setSnap(cleanSnap(t));
        setLastSync(Date.now());
        setError(null);
      } catch (e) {
        if (!alive) return;
        setError(e instanceof ApiError ? e.message : "Failed to load CrowdPulse console");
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
  }, [user, pollMs]);

  const onTwinInvalidate = useCallback(async (hint?: TwinSnapshot | null) => {
    try {
      if (hint?.zones?.length) setSnap(cleanSnap(hint));
      else setSnap(cleanSnap(await fetchTwinSnapshot()));
      setLastSync(Date.now());
      setMapFlash(true);
      setPollMs(2000);
      window.setTimeout(() => setMapFlash(false), 1600);
      window.setTimeout(() => setPollMs(5000), 20000);
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Twin refresh failed");
    }
  }, []);

  const onDetectionReady = useCallback((p: DetectionProof) => setProof(p), []);

  const onAlertAcked = useCallback((alert: TwinSnapshot["alerts"][number]) => {
    setSnap((prev) =>
      prev ? { ...prev, alerts: prev.alerts.map((a) => (a.id === alert.id ? alert : a)) } : prev,
    );
  }, []);

  const onVenueSaved = useCallback(
    (v: Venue) => {
      setVenue(v);
      void onTwinInvalidate();
    },
    [onTwinInvalidate],
  );

  // ── restore the latest annotated clip after a refresh ──
  useEffect(() => {
    if (!user) return;
    let alive = true;
    (async () => {
      try {
        const vids = await fetchVideos();
        for (const v of vids.slice(0, 12)) {
          try {
            const d = await fetchDetections(v.id);
            const ann = d.annotated_url || (d.summary?.annotated_url as string | undefined) || null;
            if (!ann) continue;
            // The API only reports a preview when the still frame exists on disk.
            const prev = d.preview_url || (d.summary?.preview_url as string | undefined) || null;
            if (!alive) return;
            setProof({
              videoId: v.id,
              annotatedUrl: ann,
              previewUrl: prev,
              maxCount: (d.summary?.max_count as number) ?? null,
              uniqueTracks: (d.summary?.unique_tracks as number) ?? null,
              filename: v.original_filename,
              backend: d.backend ?? null,
            });
            return;
          } catch {
            /* try next video */
          }
        }
      } catch {
        /* ignore */
      }
    })();
    return () => {
      alive = false;
    };
  }, [user]);

  const zones = snap?.zones;
  const maxRisk = useMemo(() => (zones?.length ? Math.max(...zones.map((z) => z.risk.dcrs)) : 0), [zones]);
  const peakZone = useMemo(
    () => (zones?.length ? [...zones].sort((a, b) => b.risk.dcrs - a.risk.dcrs)[0]?.zone.code ?? null : null),
    [zones],
  );
  const bands = useMemo<Bands>(() => {
    const c: Bands = { green: 0, yellow: 0, orange: 0, red: 0 };
    for (const z of zones || []) if (z.risk.band in c) c[z.risk.band as keyof Bands] += 1;
    return c;
  }, [zones]);
  const peopleInView = useMemo(() => (zones || []).reduce((s, z) => s + (z.metrics.count || 0), 0), [zones]);
  const openAlerts = useMemo(
    () =>
      (snap?.alerts || []).filter((a) => (a.actions || []).some((x) => (x.status || "pending").toLowerCase() === "pending"))
        .length,
    [snap],
  );

  if (!user) {
    return (
      <div className="cp-console flex flex-col items-center justify-center gap-3 text-sm text-mist">
        <span className="h-8 w-8 animate-spin rounded-full border-2 border-line border-t-accent" aria-hidden />
        Checking control-room session…
      </div>
    );
  }

  return (
    <Ctx.Provider
      value={{
        user,
        snap,
        venue,
        health,
        error,
        loading,
        lastSync,
        mapFlash,
        proof,
        maxRisk,
        peakZone,
        bands,
        peopleInView,
        openAlerts,
        onTwinInvalidate,
        onDetectionReady,
        onAlertAcked,
        onVenueSaved,
        onProfileSaved: setUser,
      }}
    >
      {children}
    </Ctx.Provider>
  );
}
