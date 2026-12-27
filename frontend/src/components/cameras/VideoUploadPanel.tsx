"use client";

import { AnalysisResult } from "@/components/cameras/AnalysisResult";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ApiError,
  deleteVideo,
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
import { BandBadge, Empty, Section, bandOfScore } from "@/components/console/ui";
import { Icon } from "@/components/console/icons";
import { getToken } from "@/services/auth";
import { announceDone, announceFailed, finishJob, patchJob, registerViewer, refreshNotifyPermission, useUploadJob } from "@/services/uploadJob";

const MAX_UPLOAD_BYTES = 500 * 1024 * 1024;

const STAGE_LABEL: Record<string, string> = {
  resolve_video: "Read video",
  detect_track_analytics: "Detect people",
  dcrs_era_recommend: "Score risk",
  twin_snapshot: "Update twin",
};

function fmtMs(ms: number): string {
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`;
}

function fmtClock(sec: number): string {
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
}

const STATUS_CHIP: Record<string, string> = {
  completed: "bg-[#d8efe9] text-[#0b414a]",
  processing: "bg-[#fbf1cf] text-[#7f5b05]",
  failed: "bg-[#fbe0e0] text-[#8d1426]",
};

function resLabel(h?: number | null): string | null {
  if (!h) return null;
  if (h >= 2000) return "4K";
  if (h >= 1400) return "1440p";
  if (h >= 1000) return "1080p";
  if (h >= 700) return "720p";
  return `${h}p`;
}

function fmtDuration(sec?: number | null): string | null {
  if (!sec || sec <= 0) return null;
  const t = Math.round(sec);
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
}

function whenLabel(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86400000);
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (diff === 0) return `Today, ${time}`;
  if (diff === 1) return `Yesterday, ${time}`;
  return d.toLocaleDateString([], { day: "numeric", month: "short" });
}

function Thumb({ v, className }: { v: VideoAsset; className: string }) {
  const [failed, setFailed] = useState(false);
  const res = resLabel(v.height);
  const dur = fmtDuration(v.duration_s);
  const src = v.has_preview && !failed ? `${getApiBase()}/api/v1/videos/${v.id}/preview?token=${encodeURIComponent(getToken() || "")}` : null;
  return (
    <span className={`relative block shrink-0 overflow-hidden ${className}`} style={{ background: "linear-gradient(135deg,#17323a,#0b1a20)" }} aria-hidden>
      {src && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} className="absolute inset-0 h-full w-full object-cover" />
      )}
      {dur && <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1.5 text-[10px] font-semibold text-white">{dur}</span>}
      {res && <span className="absolute bottom-1 right-1 rounded bg-black/60 px-1.5 text-[10px] font-semibold text-white">{res}</span>}
    </span>
  );
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024)?.toFixed(1)} KB`;
  return `${(n / (1024 * 1024))?.toFixed(1)} MB`;
}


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
  // The job's progress and result live in a shared store, so they survive opening another page.
  const { busy, phase, message, warning, error, lastResult, notify } = useUploadJob();
  const setBusy = (v: boolean) => patchJob({ busy: v });
  const setPhase = (v: "idle" | "upload" | "analyze" | "detect" | "pipeline") => patchJob({ phase: v });
  const setMessage = (v: string | null) => patchJob({ message: v });
  const setWarning = (v: string | null) => patchJob({ warning: v });
  const setError = (v: string | null) => patchJob({ error: v });
  const setLastResult = (v: DetectionResult | null) => patchJob({ lastResult: v });
  const [engine, setEngine] = useState<string>("");
  const [jobName, setJobName] = useState<string>("");
  const [elapsed, setElapsed] = useState(0);
  const startedAt = useRef<number | null>(null);
  const [filter, setFilter] = useState<"all" | "processing" | "completed">("all");
  const [q, setQ] = useState("");
  const [sortBy, setSortBy] = useState<"new" | "risk" | "size" | "name">("new");
  const [view, setView] = useState<"list" | "grid">("list");
  const [confirmKey, setConfirmKey] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const router = useRouter();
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

  useEffect(() => registerViewer(), []);
  useEffect(() => refreshNotifyPermission(), []);

  useEffect(() => {
    refresh();
    const id = setInterval(refresh, 8000);
    return () => clearInterval(id);
  }, [refresh]);

  useEffect(() => {
    if (!busy) {
      startedAt.current = null;
      setElapsed(0);
      return;
    }
    if (startedAt.current === null) startedAt.current = Date.now();
    const t = window.setInterval(() => setElapsed(Math.floor((Date.now() - (startedAt.current || Date.now())) / 1000)), 1000);
    return () => window.clearInterval(t);
  }, [busy]);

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
    setJobName(file.name);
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
      announceDone(result);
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
      announceFailed(e instanceof ApiError ? e.message : "Something went wrong.");
      setMessage(null);
    } finally {
      finishJob();
    }
  };

  const onProcess = async (id: string) => {
    setJobName(videos.find((x) => x.id === id)?.original_filename || "");
    setBusy(true);
    setPhase("detect");
    setError(null);
    setWarning(null);
    setMessage("Detecting people · tracking · zone analytics · DCRS…");
    try {
      const result = await processVideo(id);
      setLastResult(result);
      announceDone(result);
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
      announceFailed(e instanceof ApiError ? e.message : "Something went wrong.");
      setMessage(null);
    } finally {
      finishJob();
    }
  };

  const onOneClickPipeline = async (sampleFilename?: string) => {
    setJobName(sampleFilename || file?.name || videos[0]?.original_filename || "");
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
      announceDone(result);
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
      announceFailed(e instanceof ApiError ? e.message : "Something went wrong.");
      setMessage(null);
    } finally {
      finishJob();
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

  // The same clip uploaded more than once is shown once. Unfinished copies are listed as "stuck" so they can be removed.
  type Group = { key: string; v: VideoAsset; n: number; stuck: string[] };
  const grouped: Group[] = (() => {
    const map = new Map<string, VideoAsset[]>();
    for (const v of videos) {
      const key = `${v.original_filename}|${v.size_bytes}`;
      map.set(key, [...(map.get(key) || []), v]);
    }
    return [...map.entries()].map(([key, all]) => {
      const rep = all.find((x) => x.status === "completed") || all[0];
      return { key, v: rep, n: all.length, stuck: all.filter((x) => x.status !== "completed").map((x) => x.id) };
    });
  })();
  const needle = q.trim().toLowerCase();
  const shown = grouped
    .filter(({ v, stuck }) =>
      (filter === "all" ? true : filter === "processing" ? v.status !== "completed" || stuck.length > 0 : v.status === "completed") &&
      (!needle || v.original_filename.toLowerCase().includes(needle)),
    )
    .sort((a, b) => {
      if (sortBy === "risk") return (b.v.peak_risk ?? -1) - (a.v.peak_risk ?? -1);
      if (sortBy === "size") return b.v.size_bytes - a.v.size_bytes;
      if (sortBy === "name") return a.v.original_filename.localeCompare(b.v.original_filename);
      return String(b.v.created_at || "").localeCompare(String(a.v.created_at || ""));
    });
  const allStuck = grouped.flatMap((g) => g.stuck);

  const removeIds = async (ids: string[]) => {
    if (!ids.length) return;
    setRemoving(true);
    setError(null);
    let failed = 0;
    for (const id of ids) {
      try {
        await deleteVideo(id);
      } catch (e) {
        failed += 1;
        setError(e instanceof ApiError ? e.message : "Could not remove the clip");
      }
    }
    setConfirmKey(null);
    setRemoving(false);
    await refresh();
    if (failed === 0) setMessage(ids.length === 1 ? "Removed 1 unfinished clip." : `Removed ${ids.length} unfinished clips.`);
  };

  const viewResults = (v: VideoAsset) => {
    onDetectionReady?.({
      videoId: v.id,
      annotatedUrl: `/api/v1/videos/${v.id}/annotated`,
      previewUrl: v.has_preview ? `/api/v1/videos/${v.id}/preview` : null,
      maxCount: v.peak_count ?? null,
      uniqueTracks: null,
      filename: v.original_filename,
    });
    router.push("/detection");
  };

  const stages = ((lastResult as unknown as { stages?: Array<{ name?: string; ms?: number }> } | null)?.stages || []);
  const peakScore = lastResult?.peak_dcrs;
  const doneMs = Number((lastResult as unknown as { elapsed_ms?: number } | null)?.elapsed_ms) || 0;
  const uploadStepDone = phase === "pipeline" || phase === "detect";
  const steps = [
    { label: "Upload clip", state: uploadStepDone ? "done" : "active" },
    { label: "Analyse clip", state: uploadStepDone ? "active" : "wait" },
    { label: "Results ready", state: "wait" },
  ] as const;
  const showResultMessage = !busy && message && !/^(Ready in|Pipeline OK|Done \()/.test(message);

  return (
    <div className="space-y-5">
      {busy && (
        <section
          className="overflow-hidden rounded-[22px] p-5 text-white sm:p-6"
          style={{ background: "linear-gradient(120deg,#137985,#0b414a)", boxShadow: "0 14px 28px -18px #0b414a" }}
          aria-live="polite"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white/80">Now processing</div>
              <div className="mt-0.5 truncate text-lg font-bold tracking-tight">{jobName || phaseLabel}</div>
            </div>
            <div className="text-right">
              <div className="text-2xl font-bold leading-none tabular-nums">{fmtClock(elapsed)}</div>
              <div className="mt-1 text-xs text-white/75">time so far</div>
            </div>
          </div>
          <ol className="mt-5 grid grid-cols-3 gap-2 text-center text-xs">
            {steps.map((st, i) => (
              <li key={st.label} className="min-w-0">
                <span
                  className={`mx-auto mb-1.5 grid h-6 w-6 place-items-center rounded-full text-[11px] font-bold ${
                    st.state === "done" ? "bg-[#9fe3ea] text-[#0b414a]" : st.state === "active" ? "bg-white text-[#0b414a] ring-4 ring-white/25" : "bg-white/20"
                  }`}
                >
                  {st.state === "done" ? <Icon name="check" size={13} /> : i + 1}
                </span>
                <span className={st.state === "wait" ? "text-white/60" : "text-white"}>{st.label}</span>
              </li>
            ))}
          </ol>
          <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/25">
            <div className="h-full rounded-full bg-[#9fe3ea] transition-all duration-300" style={{ width: `${20 + progressPulse * 0.7}%` }} />
          </div>
          <p className="mt-3 text-xs text-white/75">
            Detecting people, scoring risk and updating the twin run together, so this bar shows activity, not exact percent.
          </p>
        </section>
      )}

      <Section title="Upload CCTV footage" hint={`MP4, MOV, AVI, MKV or WEBM, up to ${formatBytes(MAX_UPLOAD_BYTES)}`}>
        <label
          onDragOver={(e) => { e.preventDefault(); if (!busy) setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => { e.preventDefault(); setDragOver(false); if (!busy) pick(e.dataTransfer.files?.[0] || null); }}
          className={`flex cursor-pointer flex-wrap items-center gap-4 rounded-2xl border-2 border-dashed px-5 py-4 transition-colors focus-within:border-accent ${
            dragOver ? "border-accent bg-accent/10" : "border-line bg-soft/60 hover:border-accent/60"
          }`}
        >
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent/10 text-accent">
            <Icon name="upload" size={20} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block break-all text-sm font-semibold text-ink">{file ? file.name : "Drop a clip here, or browse"}</span>
            <span className="mt-0.5 block text-xs text-mist">
              {file ? `${formatBytes(file.size)}, ready to analyse` : "The whole clip is sampled, not only the first seconds"}
            </span>
          </span>
          <span className="btn-outline btn-sm pointer-events-none shrink-0">Browse</span>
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

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button type="button" onClick={onAnalyzeCctv} disabled={busy || !file} className="btn-primary">
            {busy && file === null && phase === "pipeline" ? "Analysing…" : "Analyse clip"}
          </button>
          <button type="button" onClick={() => onOneClickPipeline()} disabled={busy} className="btn-outline">
            Re-run latest
          </button>
          <span className="ml-1 mr-1 text-xs text-mist">Try a sample</span>
          {(
            [
              ["sparse_crowd.mp4", "Sparse"],
              ["medium_crowd.mp4", "Medium"],
              ["dense_crowd.mp4", "Dense"],
            ] as const
          ).map(([fname, label]) => (
            <button key={fname} type="button" disabled={busy} onClick={() => onOneClickPipeline(fname)} className="btn-ghost btn-sm">
              {label}
            </button>
          ))}
        </div>

        <label className="mt-4 block max-w-xl">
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

        {notify === "denied" && (
          <p className="mt-4 text-xs text-mist">
            Notifications are blocked for this site. To get a message when an analysis finishes, allow them in your browser settings.
          </p>
        )}

        <div className="mt-4 space-y-2 empty:hidden" aria-live="polite">
          {showResultMessage && <p className="notice notice-ok">{message}</p>}
          {warning && <p className="notice notice-warn">{warning}</p>}
          {error && <p className="notice notice-error">{error}</p>}
        </div>
      </Section>

      {lastResult && !busy && (
        <Section
          title="Last result"
          hint={doneMs ? `Done in ${fmtMs(doneMs)}` : "Analysis finished"}
          action={
            <Link href="/detection" className="btn-primary btn-sm">
              View results
            </Link>
          }
        >
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            <div className="rounded-xl bg-soft p-3">
              <div className="text-xs text-mist">Busiest zone</div>
              <div className="mt-1 text-xl font-bold tracking-tight text-accent">{lastResult.peak_zone ? `Zone ${lastResult.peak_zone}` : "n/a"}</div>
            </div>
            <div className="rounded-xl bg-soft p-3">
              <div className="text-xs text-mist">Risk score</div>
              <div className="mt-1 flex items-center gap-2 text-xl font-bold tracking-tight text-ink">
                {typeof peakScore === "number" ? peakScore.toFixed(0) : "n/a"}
                {typeof peakScore === "number" && <BandBadge band={bandOfScore(peakScore)} />}
              </div>
            </div>
            <div className="rounded-xl bg-soft p-3">
              <div className="text-xs text-mist">Most people at once</div>
              <div className="mt-1 text-xl font-bold tracking-tight text-ink">{lastResult.summary?.max_count?.toLocaleString?.() ?? "n/a"}</div>
            </div>
            <div className="rounded-xl bg-soft p-3">
              <div className="text-xs text-mist">Alerts</div>
              <div className="mt-1 text-xl font-bold tracking-tight text-ink">{lastResult.alerts?.length ?? 0}</div>
            </div>
          </div>
          {stages.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {stages.map((st, i) => (
                <span key={i} className="inline-flex items-center gap-1.5 rounded-full border border-line px-2.5 py-1 text-xs text-mist">
                  <Icon name="check" size={12} className="text-accent" />
                  {STAGE_LABEL[String(st.name)] || String(st.name)}
                  {typeof st.ms === "number" && st.ms > 0 ? <span className="text-ink">{fmtMs(st.ms)}</span> : null}
                </span>
              ))}
            </div>
          )}
        </Section>
      )}

      {lastResult && !busy && <AnalysisResult result={lastResult} />}

      <Section
        title="Recent uploads"
        hint={engine ? `Detector: ${engine}` : "Checking detector…"}
        action={
          <div className="flex items-center gap-2">
            {allStuck.length > 0 && (
              confirmKey === "__all" ? (
                <span className="flex items-center gap-1.5 text-xs">
                  <span className="text-mist">Remove {allStuck.length} unfinished?</span>
                  <button type="button" disabled={removing} onClick={() => removeIds(allStuck)} className="btn-primary btn-sm">Yes, remove</button>
                  <button type="button" onClick={() => setConfirmKey(null)} className="btn-ghost btn-sm">Keep</button>
                </span>
              ) : (
                <button type="button" disabled={busy} onClick={() => setConfirmKey("__all")} className="btn-outline btn-sm" title={busy ? "Wait for the current analysis to finish" : undefined}>
                  Clear unfinished ({allStuck.length})
                </button>
              )
            )}
            <div className="inline-flex overflow-hidden rounded-full border border-line" role="group" aria-label="View">
              {(
                [
                  ["list", "List view", "M4 6h16M4 12h16M4 18h16"],
                  ["grid", "Cards view", "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"],
                ] as const
              ).map(([key, label, d]) => (
                <button key={key} type="button" aria-label={label} aria-pressed={view === key} onClick={() => setView(key)} className={`grid h-8 w-9 place-items-center ${view === key ? "bg-[#e4f2f3] text-[#0b414a]" : "text-mist"}`}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
                </button>
              ))}
            </div>
          </div>
        }
      >
        {grouped.length > 0 && (
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <label className="flex h-9 min-w-[160px] flex-1 items-center gap-2 rounded-full border border-line bg-white/60 px-3 text-sm">
              <Icon name="search" size={14} className="text-mist" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search clips" aria-label="Search clips" className="h-8 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-mist" />
            </label>
            {(
              [
                ["all", "All"],
                ["processing", `Unfinished${allStuck.length ? ` ${allStuck.length}` : ""}`],
                ["completed", "Completed"],
              ] as const
            ).map(([key, label]) => (
              <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)} className={`rounded-full border px-3 py-1.5 text-xs font-medium ${filter === key ? "border-[#0b414a] bg-[#0b414a] text-white" : "border-line text-mist"}`}>
                {label}
              </button>
            ))}
            <select value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)} aria-label="Sort clips" className="h-9 rounded-full border border-line bg-white/60 px-3 text-xs text-ink">
              <option value="new">Newest first</option>
              <option value="risk">Highest risk</option>
              <option value="size">Largest file</option>
              <option value="name">Name A to Z</option>
            </select>
          </div>
        )}
        {!grouped.length && <Empty title="No videos uploaded yet">Your clips are listed here so you can process them again.</Empty>}
        {grouped.length > 0 && shown.length === 0 && <p className="px-5 py-6 text-center text-sm text-mist">No clips match. Try a different search or filter.</p>}
        <div className={view === "grid" ? "grid gap-3 sm:grid-cols-2 xl:grid-cols-3" : "divide-y divide-line"}>
          {shown.slice(0, 24).map(({ key, v, n, stuck }) => {
            const done = v.status === "completed";
            const unfinished = !done;
            const band = v.peak_risk != null ? (v.peak_band || bandOfScore(v.peak_risk)) : null;
            const chip = (
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS_CHIP[v.status] || "bg-soft text-mist"}`}>
                {v.status.charAt(0).toUpperCase() + v.status.slice(1)}
              </span>
            );
            const meta = (
              <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-mist">
                <span>{formatBytes(v.size_bytes)}</span>
                {whenLabel(v.created_at) && <span>{whenLabel(v.created_at)}</span>}
                {chip}
                {done && v.peak_risk != null && band && <BandBadge band={band}>{`Risk ${v.peak_risk.toFixed(0)}`}</BandBadge>}
              </span>
            );
            const confirming = confirmKey === key;
            const extraStuck = done ? stuck : [];
            const actions = (
              <span className="flex flex-wrap items-center gap-1.5">
                {done && (
                  <>
                    <button type="button" onClick={() => viewResults(v)} className="btn-primary btn-sm">View results</button>
                    <button type="button" onClick={() => onProcess(v.id)} disabled={busy} className="btn-ghost btn-sm">Process again</button>
                  </>
                )}
                {unfinished && v.status !== "processing" && (
                  <button type="button" onClick={() => onProcess(v.id)} disabled={busy} className="btn-outline btn-sm">Process</button>
                )}
                {unfinished && v.status === "processing" && <span className="text-xs text-mist">Processing…</span>}
                {(unfinished || extraStuck.length > 0) &&
                  (confirming ? (
                    <span className="flex items-center gap-1.5 text-xs">
                      <button type="button" disabled={removing} onClick={() => removeIds(stuck)} className="btn-primary btn-sm">Yes, remove</button>
                      <button type="button" onClick={() => setConfirmKey(null)} className="btn-ghost btn-sm">Keep</button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={busy && v.status === "processing"}
                      onClick={() => setConfirmKey(key)}
                      className="btn-ghost btn-sm text-[#8d1426]"
                      title={busy && v.status === "processing" ? "Wait for the current analysis to finish" : "Remove this unfinished clip"}
                    >
                      {unfinished ? "Remove" : `Remove ${extraStuck.length} stuck`}
                    </button>
                  ))}
              </span>
            );
            const name = (
              <span className="block truncate text-sm font-medium text-ink" title={v.original_filename}>
                {v.original_filename}
                {n > 1 && <span className="ml-1.5 text-xs font-semibold text-accent">×{n}</span>}
              </span>
            );
            return view === "grid" ? (
              <div key={key} className="overflow-hidden rounded-2xl border border-line bg-white/70 transition-transform duration-200 hover:-translate-y-0.5">
                <Thumb v={v} className="h-28 w-full" />
                <div className="p-3">
                  {name}
                  {meta}
                  {confirming && unfinished && <p className="mt-2 text-xs text-mist">If this clip is running right now, it will stop.</p>}
                  <div className="mt-2.5">{actions}</div>
                </div>
              </div>
            ) : (
              <div key={key} className="flex items-center gap-3 py-3">
                <Thumb v={v} className="h-12 w-[84px] rounded-[10px]" />
                <span className="min-w-0 flex-1">
                  {name}
                  {meta}
                  {confirming && unfinished && <span className="mt-1 block text-xs text-mist">If this clip is running right now, it will stop.</span>}
                </span>
                <span className="shrink-0">{actions}</span>
              </div>
            );
          })}
        </div>
      </Section>
    </div>
  );
}
