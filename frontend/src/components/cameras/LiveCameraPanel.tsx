"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import {
  ApiError,
  deleteLiveCamera,
  fetchLiveCameras,
  fetchLiveFrame,
  fetchLiveStatus,
  LiveCamera,
  LiveCameraInput,
  LiveStatus,
  saveLiveCamera,
  startLive,
  stopLive,
  testLiveCamera,
} from "@/services/api";
import { AnalysisResult } from "@/components/cameras/AnalysisResult";
import { WebcamMonitor } from "@/components/cameras/WebcamPanel";
import { useConsole } from "@/components/console/ConsoleProvider";
import { DecisionQueue } from "@/components/risk/DecisionQueue";
import { Empty, Section } from "@/components/console/ui";

const EMPTY = { name: "", address: "", username: "", password: "", area_m2: "" };

/** The same alerts and recommended actions as after an upload. */
function LiveAlerts() {
  const { snap, onAlertAcked } = useConsole();
  return <DecisionQueue alerts={snap?.alerts || []} onAcked={onAlertAcked} />;
}

export function LiveCameraPanel() {
  const [form, setForm] = useState(EMPTY);
  const [cameras, setCameras] = useState<LiveCamera[]>([]);
  const [status, setStatus] = useState<LiveStatus | null>(null);
  const [picture, setPicture] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [webcamOn, setWebcamOn] = useState(false);
  const [webcamArea, setWebcamArea] = useState("");

  const watching = !!status && status.state !== "stopped";

  const fail = (e: unknown) => setNote({ ok: false, text: e instanceof ApiError ? e.message : "Something went wrong" });

  const load = useCallback(async () => {
    try {
      const [rows, now] = await Promise.all([fetchLiveCameras(), fetchLiveStatus()]);
      setCameras(rows);
      setStatus(now);
    } catch (e) {
      fail(e);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // While watching: picture every second, numbers and alerts every two seconds
  useEffect(() => {
    if (!watching) {
      setPicture(null);
      return;
    }
    let alive = true;
    let url: string | null = null;
    let ticks = 0;
    let working = false;
    const id = window.setInterval(async () => {
      if (working) return;
      working = true;
      try {
        const blob = await fetchLiveFrame();
        if (alive) {
          if (url) URL.revokeObjectURL(url);
          url = blob ? URL.createObjectURL(blob) : null;
          setPicture(url);
        }
        if (ticks++ % 2 === 0) {
          const now = await fetchLiveStatus();
          if (alive) setStatus(now);
        }
      } catch {
        /* the next tick retries */
      } finally {
        working = false;
      }
    }, 1000);
    return () => {
      alive = false;
      window.clearInterval(id);
      if (url) URL.revokeObjectURL(url);
    };
  }, [watching]);

  const input = (): LiveCameraInput => ({
    ...form,
    area_m2: form.area_m2 ? Number(form.area_m2) : null,
  });
  const complete = !!form.name.trim() && !!form.address.trim();

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setNote(null);
    try {
      await work();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const onTest = () =>
    run(async () => {
      const result = await testLiveCamera(input());
      setNote({ ok: result.ok, text: result.message });
    });

  const onStart = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      const saved = await saveLiveCamera(input());
      setForm(EMPTY);
      setCameras(await fetchLiveCameras());
      setStatus(await startLive(saved.id));
    });
  };

  const field = (key: keyof typeof EMPTY, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="block">
      <span className="field-label">{label}</span>
      <input className="field" value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} {...props} />
    </label>
  );

  if (webcamOn) {
    return <WebcamMonitor areaM2={webcamArea ? Number(webcamArea) : null} alerts={<LiveAlerts />} onStop={() => setWebcamOn(false)} />;
  }

  if (watching && status.camera) {
    const { camera, result } = status;
    return (
      <div className="grid items-start gap-5 xl:grid-cols-12">
        <div className="min-w-0 space-y-5 xl:col-span-7">
          <Section title={camera.name} hint="Live CCTV">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm" aria-live="polite">
              <span className={`font-semibold ${status.state === "live" ? "text-signal-green" : "text-signal-orange"}`}>
                {status.state !== "live"
                  ? status.message
                  : result
                    ? `● Live. Result updated ${result.age_seconds} ${result.age_seconds === 1 ? "second" : "seconds"} ago`
                    : "● Live. Analysing the first few seconds…"}
              </span>
              <button type="button" className="btn-ghost btn-sm" disabled={busy} onClick={() => run(async () => setStatus(await stopLive()))}>
                Stop monitoring
              </button>
            </div>
            {picture ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={picture} alt={`Live picture from ${camera.name}`} className="w-full rounded-lg bg-black" />
            ) : (
              <Empty title="No picture yet">The picture appears when the camera answers.</Empty>
            )}
            {status.state === "live" && status.message && <p className="notice notice-error mt-3">{status.message}</p>}
          </Section>
          {result && <AnalysisResult result={result} />}
        </div>
        <div className="space-y-5 xl:col-span-5">
          <LiveAlerts />
        </div>
      </div>
    );
  }

  return (
    <div className="grid items-start gap-5 xl:grid-cols-12">
      <div className="min-w-0 space-y-5 xl:col-span-7">
      <Section title="Connect a CCTV camera" hint="Get the stream address from your CCTV administrator">
        <form className="space-y-4" onSubmit={onStart}>
          {field("name", "Camera name", { placeholder: "For example Gate C entrance", maxLength: 80, required: true })}
          {field("address", "Stream address", { placeholder: "rtsp://192.168.1.64:554/stream1", required: true })}
          <div className="grid grid-cols-2 gap-3">
            {field("username", "CCTV username", { autoComplete: "off" })}
            {field("password", "CCTV password", { type: "password", autoComplete: "new-password" })}
          </div>
          {field("area_m2", "Ground area the camera covers, in m² (optional)", { type: "number", min: 1, step: "any", placeholder: "For example 120" })}
          {note && <p className={`notice ${note.ok ? "notice-ok" : "notice-error"}`} role="status">{note.text}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="btn-primary" disabled={busy || !complete}>Start live monitoring</button>
            <button type="button" className="btn-ghost" disabled={busy || !complete} onClick={onTest}>
              {busy ? "Please wait…" : "Test connection"}
            </button>
          </div>
        </form>
      </Section>
      <Section title="Use this computer's webcam" hint="For a laptop or PC with a webcam">
        <div className="space-y-4">
          <p className="text-sm text-mist">
            Your browser opens the webcam of the computer you are using, and the pictures are analysed like an uploaded video.
          </p>
          <label className="block">
            <span className="field-label">Ground area the camera covers, in m² (optional)</span>
            <input
              className="field"
              type="number"
              min={1}
              step="any"
              placeholder="For example 120"
              value={webcamArea}
              onChange={(e) => setWebcamArea(e.target.value)}
            />
          </label>
          <button type="button" className="btn-ghost" onClick={() => setWebcamOn(true)}>
            Use this computer&apos;s webcam
          </button>
        </div>
      </Section>
      </div>
      <Section title="Saved cameras" className="xl:col-span-5">
        {!cameras.length && <Empty title="No cameras yet">A camera is saved when you start monitoring it.</Empty>}
        <ul className="divide-y divide-line text-sm text-ink">
          {cameras.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-3 py-3">
              <span className="min-w-0">
                <span className="block truncate font-semibold">{c.name}</span>
                <span className="block truncate text-xs text-mist">{c.area_m2 ? `${c.area_m2} m²` : "Venue zone areas"}</span>
              </span>
              <span className="flex shrink-0 gap-2">
                <button type="button" className="btn-ghost btn-sm" disabled={busy} onClick={() => run(async () => setStatus(await startLive(c.id)))}>
                  Start
                </button>
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  disabled={busy}
                  onClick={() => run(async () => { await deleteLiveCamera(c.id); setCameras(await fetchLiveCameras()); })}
                >
                  Remove
                </button>
              </span>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}
