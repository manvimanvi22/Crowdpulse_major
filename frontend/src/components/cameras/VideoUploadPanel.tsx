"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ApiError,
  DetectionResult,
  fetchDetectorStatus,
  fetchVideos,
  getApiBase,
  processVideo,
  runPipeline,
  TwinSnapshot,
  uploadVideo,
  VideoAsset,
} from "@/services/api";
import { getToken } from "@/services/auth";
import { BandBadge, Empty, Section } from "@/components/console/ui";
import { Icon } from "@/components/console/icons";

const MAX_UPLOAD_BYTES = 500 * 1024 * 1024;

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024)?.toFixed(1)} KB`;
  return `${(n / (1024 * 1024))?.toFixed(1)} MB`;
}

type Phase = "idle" | "upload" | "analyze" | "detect" | "pipeline";

export function VideoUploadPanel({
  onTwinInvalidate,
  onDetectionReady,
}: {
  onTwinInvalidate?: (hint?: TwinSnapshot | null) => void | Promise<void>;
  onDetectionReady?: (info: {
    videoId: string;
    annotatedUrl: string;
    previewUrl?: string | null;
    maxCount?: number | null;
    uniqueTracks?: number | null;
    filename?: string | null;
  }) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [videos, setVideos] = useState<VideoAsset[]>([]);
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [message, setMessage] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [engine, setEngine] = useState<string>("");
  const [lastResult, setLastResult] = useState<DetectionResult | null>(null);
  const [progressPulse, setProgressPulse] = useState(0);
  const [visibleArea, setVisibleArea] = useState<string>("");
  const areaNum = Number(visibleArea);
  const visibleAreaM2 = Number.isFinite(areaNum) && areaNum > 0 ? areaNum : undefined;

  const refresh = useCallback(async () => {
    try {
      const [rows, det] = await Promise.all([fetchVideos(), fetchDetectorStatus()]);
      setVideos(rows);
      setEngine(`${det.backend}/${det.engine}`);
    } catch (e) {
      if (e instanceof ApiError) setError(e.message);
    }
  }, []);

  useEffect(() => {
    refresh();
    const id = setInterval(refresh, 8000);
    return () => clearInterval(id);
  }, [refresh]);

  useEffect(() => {
    if (!busy) {
      setProgressPulse(0);
      return;
    }
    const id = window.setInterval(() => setProgressPulse((p) => (p + 8) % 100), 280);
    return () => window.clearInterval(id);
  }, [busy]);

  const onAnalyzeCctv = async () => {
    if (!file) {
      setError("Choose a video file first");
      return;
    }
    if (file.size <= 0) {
      setError("Selected file is empty");
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setError(`File too large (max ${formatBytes(MAX_UPLOAD_BYTES)})`);
      return;
    }
    setBusy(true);
    setPhase("analyze");
    setError(null);
    setWarning(null);
    try {
      setMessage(`Uploading ${file.name}…`);
      const saved = await uploadVideo(file, "control-room CCTV ingest");
      setFile(null);
      await refresh();
      setPhase("pipeline");
      setMessage("Analyzing full clip: detect → track → zones → DCRS → recommendations…");
      const result = await runPipeline({
        video_id: saved.id,
        use_latest_upload: false,
        include_twin: true,
        visible_area_m2: visibleAreaM2,
      });
      setLastResult(result);
      if (result.annotated_url && result.video?.id) {
        onDetectionReady?.({
          videoId: result.video.id,
          annotatedUrl: result.annotated_url,
          previewUrl: result.preview_url,
          maxCount: result.summary?.max_count,
          uniqueTracks: result.summary?.unique_tracks,
          filename: result.video.original_filename,
        });
      }
      if (result.warning || result.empty_detections) {
        setWarning(result.warning || "No people detected in sampled frames.");
      }
      const stageNames = (result.stages || []).map((s) => String(s.name)).join(" → ");
      setMessage(
        `Ready in ${result.elapsed_ms}ms · peak ${result.peak_zone}:${result.peak_band} ` +
          `DCRS=${result.peak_dcrs?.toFixed?.(0) ?? result.peak_dcrs} · alerts=${result.alerts?.length ?? 0}` +
          (result.annotated_url ? " · annotated video ready" : "") +
          ` · ${stageNames}`,
      );
      await refresh();
      await onTwinInvalidate?.(result.twin || null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "CCTV analysis failed");
      setMessage(null);
    } finally {
      setBusy(false);
      setPhase("idle");
    }
  };

  const onProcess = async (id: string) => {
    setBusy(true);
    setPhase("detect");
    setError(null);
    setWarning(null);
    setMessage("Detecting people · tracking · zone analytics · DCRS…");
    try {
      const result = await processVideo(id);
      setLastResult(result);
      if (result.annotated_url && result.video?.id) {
        onDetectionReady?.({
          videoId: result.video.id,
          annotatedUrl: result.annotated_url,
          previewUrl: result.preview_url,
          maxCount: result.summary?.max_count,
          uniqueTracks: result.summary?.unique_tracks,
          filename: result.video.original_filename,
        });
      }
      if (result.warning || result.empty_detections) {
        setWarning(result.warning || "No people detected in sampled frames.");
      }
      const zones = result.zone_summary || result.summary.zone_summary || {};
      const zoneTxt = Object.entries(zones)
        .map(([code, z]) => `${code}:${z.latest_count}`)
        .join(" ");
      const peak =
        result.peak_zone && result.peak_band
          ? ` · peak ${result.peak_zone}:${result.peak_band} DCRS=${result.peak_dcrs?.toFixed?.(0) ?? result.peak_dcrs}`
          : "";
      setMessage(
        `Done (${result.backend}/${result.engine}` +
          `${result.tracker ? "+" + result.tracker : ""}) · tracks=${result.summary.unique_tracks ?? "-"} · max=${result.summary.max_count} · zones[${zoneTxt}]${peak}`,
      );
      await refresh();
      await onTwinInvalidate?.(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Detection failed");
      setMessage(null);
    } finally {
      setBusy(false);
      setPhase("idle");
    }
  };

  const onOneClickPipeline = async (sampleFilename?: string) => {
    setBusy(true);
    setPhase("pipeline");
    setError(null);
    setWarning(null);
    // If user picked a local file, upload it first so pipeline uses *that* clip
    let uploadedId: string | undefined;
    try {
      if (!sampleFilename && file) {
        setMessage(`Uploading ${file.name} then running detection pipeline…`);
        const saved = await uploadVideo(file);
        uploadedId = saved.id;
        setFile(null);
        await refresh();
      }
      setMessage(
        sampleFilename
          ? `Pipeline on sample ${sampleFilename}…`
          : uploadedId
            ? "Detecting people (boxes + IDs) → analytics → DCRS → twin…"
            : "Pipeline: resolve → detect → analytics → DCRS → explain → recommend → twin…",
      );
      const result = await runPipeline(
        sampleFilename
          ? {
              sample_filename: sampleFilename,
              use_latest_upload: false,
              include_twin: true,
            }
          : uploadedId
            ? {
                video_id: uploadedId,
                use_latest_upload: false,
                include_twin: true,
                visible_area_m2: visibleAreaM2,
              }
            : {
                use_latest_upload: videos.length > 0,
                include_twin: true,
                visible_area_m2: visibleAreaM2,
              },
      );
      setLastResult(result);
      if (result.annotated_url && result.video?.id) {
        onDetectionReady?.({
          videoId: result.video.id,
          annotatedUrl: result.annotated_url,
          previewUrl: result.preview_url,
          maxCount: result.summary?.max_count,
          uniqueTracks: result.summary?.unique_tracks,
          filename: result.video.original_filename,
        });
      }
      if (result.warning || result.empty_detections) {
        setWarning(result.warning || "No people detected in sampled frames.");
      }
      const stageNames = (result.stages || []).map((s) => String(s.name)).join(" → ");
      setMessage(
        `Pipeline OK in ${result.elapsed_ms}ms · peak ${result.peak_zone}:${result.peak_band} ` +
          `DCRS=${result.peak_dcrs?.toFixed?.(0) ?? result.peak_dcrs} · alerts=${result.alerts?.length ?? 0}` +
          (result.annotated_url ? " · annotated video ready" : "") +
          ` · ${stageNames}`,
      );
      await refresh();
      await onTwinInvalidate?.(result.twin || null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Pipeline failed");
      setMessage(null);
    } finally {
      setBusy(false);
      setPhase("idle");
    }
  };

  const phaseLabel =
    phase === "upload"
      ? "Uploading"
      : phase === "analyze"
        ? "Uploading & analyzing CCTV"
        : phase === "detect"
          ? "Processing video"
          : phase === "pipeline"
            ? "Running detection pipeline"
            : "";

  const [dragOver, setDragOver] = useState(false);
  const pick = (f: File | null) => {
          setError(null);
          setWarning(null);
          if (!f) {
            setFile(null);
            return;
          }
          const name = f.name.toLowerCase();
          const okExt = /\.(mp4|avi|mov|mkv|webm|mpeg|mpg|m4v|ts)$/i.test(name);
          if (!okExt && !f.type.startsWith("video/")) {
            setFile(null);
            setError("Unsupported file. Use MP4, MOV, AVI, MKV, or WEBM.");
            return;
          }
          if (f.size <= 0) {
            setFile(null);
            setError("Selected file is empty");
            return;
          }
          if (f.size > MAX_UPLOAD_BYTES) {
            setFile(null);
            setError(`File too large (max ${formatBytes(MAX_UPLOAD_BYTES)})`);
            return;
          }
          setFile(f);
          setMessage(`Selected ${f.name} (${formatBytes(f.size)}) . Click Analyse clip.`);
  };

  const zoneRows = lastResult ? Object.entries(lastResult.zone_summary || lastResult.summary.zone_summary || {}) : [];
  const densityMode = lastResult?.backend === "density-map";
  const withToken = (url: string) => `${getApiBase()}${url}?token=${encodeURIComponent(getToken() || "")}`;

  return (
    <div className="grid items-start gap-5 xl:grid-cols-12">
      <div className="min-w-0 space-y-5 xl:col-span-7">
        <Section title="Upload CCTV footage" hint={`MP4, MOV, AVI, MKV or WEBM, up to ${formatBytes(MAX_UPLOAD_BYTES)}`}>
          <label
            onDragOver={(e) => { e.preventDefault(); if (!busy) setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => { e.preventDefault(); setDragOver(false); if (!busy) pick(e.dataTransfer.files?.[0] || null); }}
            className={`flex cursor-pointer flex-col items-center rounded-xl border-2 border-dashed px-4 py-8 text-center transition-colors focus-within:border-accent ${
              dragOver ? "border-accent bg-accent/10" : "border-line bg-soft/60 hover:border-accent/60"
            }`}
          >
            <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-accent/10 text-accent">
              <Icon name="upload" size={22} />
            </span>
            <span className="break-all text-sm font-semibold text-ink">
              {file ? file.name : "Drop a clip here, or browse"}
            </span>
            <span className="mt-1 text-xs text-mist">
              {file ? `${formatBytes(file.size)}, ready to analyse` : "The whole clip is sampled, not only the first seconds"}
            </span>
            <input
              type="file"
              accept="video/*,.mp4,.avi,.mov,.mkv,.webm,.mpeg,.mpg,.m4v,.ts"
              disabled={busy}
              onClick={(e) => {
                // Allow selecting the same file again
                (e.target as HTMLInputElement).value = "";
              }}
              onChange={(e) => pick(e.target.files?.[0] || null)}
              className="sr-only"
            />
          </label>

          <label className="mt-4 block">
            <span className="field-label">Ground area the camera covers, in m² (optional)</span>
            <input
              type="number"
              min={1}
              step="any"
              value={visibleArea}
              onChange={(e) => setVisibleArea(e.target.value)}
              placeholder="For example 120"
              className="field"
            />
            <span className="mt-1.5 block text-xs text-mist">
              Fill this in for close-up cameras so people per m² is accurate. Leave empty to use the venue zone areas.
            </span>
          </label>

          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" onClick={onAnalyzeCctv} disabled={busy || !file} className="btn-primary">
              {busy && file === null && phase === "pipeline" ? "Analysing…" : "Analyse clip"}
            </button>
            <button type="button" onClick={() => onOneClickPipeline()} disabled={busy} className="btn-outline">
              Re-run latest
            </button>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4">
            <span className="mr-1 text-xs text-mist">Try a sample</span>
            {(
              [
                ["sparse_crowd.mp4", "Sparse"],
                ["medium_crowd.mp4", "Medium"],
                ["dense_crowd.mp4", "Dense"],
                ["real_world_crowd.mp4", "Real CCTV"],
              ] as const
            ).map(([fname, label]) => (
              <button key={fname} type="button" disabled={busy} onClick={() => onOneClickPipeline(fname)} className="btn-ghost btn-sm">
                {label}
              </button>
            ))}
          </div>

          <div className="mt-4 space-y-2 empty:hidden" aria-live="polite">
            {busy && (
              <div className="rounded-lg border border-accent/30 bg-accent/10 p-3">
                <div className="mb-2 flex items-center justify-between text-xs font-semibold text-accent">
                  <span>{phaseLabel}</span>
                  <span>Please wait</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-line">
                  <div className="h-full rounded-full bg-accent transition-all duration-300" style={{ width: `${20 + progressPulse * 0.7}%` }} />
                </div>
              </div>
            )}
            {message && <p className="notice notice-ok">{message}</p>}
            {warning && <p className="notice notice-warn">{warning}</p>}
            {error && <p className="notice notice-error">{error}</p>}
          </div>
        </Section>

        {lastResult && (
          <Section
            title="Result"
            hint={
              lastResult.peak_band
                ? `Highest risk in zone ${lastResult.peak_zone}, score ${lastResult.peak_dcrs?.toFixed?.(0)}`
                : "Zone counts for this clip"
            }
          >
            {lastResult.annotated_url ? (
              <video
                key={lastResult.annotated_url}
                className="mb-4 aspect-video w-full rounded-lg bg-black object-contain"
                controls
                autoPlay
                muted
                playsInline
                poster={lastResult.preview_url ? withToken(lastResult.preview_url) : undefined}
                src={withToken(lastResult.annotated_url)}
              />
            ) : lastResult.preview_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={withToken(lastResult.preview_url)} alt="Annotated detection preview" className="mb-4 w-full rounded-lg" />
            ) : null}

            <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
              {zoneRows.map(([code, z]) => {
                const risk = lastResult.risk_by_zone?.[code];
                const band = risk?.band ? String(risk.band) : "";
                return (
                  <div key={code} className="rounded-lg border border-line bg-soft/60 p-3">
                    <div className="flex items-center justify-between gap-1 text-xs text-mist">
                      Zone {code}
                      {risk && <BandBadge band={band}>{risk.dcrs?.toFixed(0)}</BandBadge>}
                    </div>
                    <div className="mt-1 font-display text-2xl font-semibold text-ink">{z.latest_count}</div>
                    <div className="text-xs text-mist">people, {z.density?.toFixed(2)}/m²</div>
                  </div>
                );
              })}
            </div>

            <details className="mt-4 rounded-lg border border-line">
              <summary className="cursor-pointer px-3 py-2.5 text-sm font-semibold text-ink">Count timeline</summary>
              <div className="max-h-48 overflow-auto border-t border-line px-3 py-2 text-xs text-mist">
                {(lastResult.timeline || []).slice(0, 20).map((p) => (
                  <div key={p.frame_index} className="py-0.5">
                    {p.time_sec?.toFixed(1)}s: {p.count} {densityMode ? "people" : "tracked"}
                    {p.zone_counts ? ` (${Object.entries(p.zone_counts).map(([k, v]) => `${k} ${v}`).join(", ")})` : ""}
                  </div>
                ))}
                {!lastResult.timeline?.length && <div className="text-signal-orange">No frames could be read from this video.</div>}
              </div>
            </details>
          </Section>
        )}
      </div>

      <Section title="Recent uploads" hint={engine ? `Detector: ${engine}` : "Checking detector…"} className="xl:col-span-5" flush>
        {!videos.length && <Empty title="No videos uploaded yet">Your clips are listed here so you can process them again.</Empty>}
        <ul className="divide-y divide-line">
          {videos.slice(0, 8).map((v) => (
            <li key={v.id} className="flex items-center gap-3 px-4 py-3 sm:px-5">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-ink" title={v.original_filename}>
                  {v.original_filename}
                </span>
                <span className="block text-xs text-mist">
                  {formatBytes(v.size_bytes)}, {v.status}
                </span>
              </span>
              <button type="button" onClick={() => onProcess(v.id)} disabled={busy || v.status === "processing"} className="btn-ghost btn-sm shrink-0">
                {v.status === "processing" ? "Processing…" : "Process"}
              </button>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}
