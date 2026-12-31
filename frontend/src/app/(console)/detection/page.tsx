"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useConsole } from "@/components/console/ConsoleProvider";
import { BandBadge, Empty, Kpi, Section } from "@/components/console/ui";
import { DetectionProofPlayer } from "@/components/cameras/DetectionProofPlayer";
import { getApiBase, fetchDetections } from "@/services/api";
import { getToken } from "@/services/auth";

type Det = Awaited<ReturnType<typeof fetchDetections>>;

export default function DetectionPage() {
  const { proof, snap } = useConsole();
  const [det, setDet] = useState<Det | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const id = proof?.videoId;

  useEffect(() => {
    if (!id) return;
    let alive = true;
    setErr(null);
    fetchDetections(id)
      .then((d) => alive && setDet(d))
      .catch((e) => alive && setErr(e instanceof Error ? e.message : "Could not load detection details"));
    return () => {
      alive = false;
    };
  }, [id]);

  const s = (det?.summary || {}) as Record<string, unknown>;
  const zs = useMemo(
    () => (s.zone_summary || {}) as Record<string, { name: string; latest_count: number; max_count: number; avg_count: number; density: number; mean_speed?: number }>,
    [s.zone_summary],
  );
  const frames = num_(s, "frames_processed");
  const dark = num_(s, "dark_frames") ?? 0;
  const lowFlags = ((det?.timeline || []) as { low_light?: boolean }[]).map((t) => !!t.low_light);
  const showDark = dark > 0 && frames != null && frames > 0;
  const allDark = showDark && dark >= (frames as number);
  const num = (k: string) => (typeof s[k] === "number" ? (s[k] as number) : null);
  const token = typeof window !== "undefined" ? getToken() : null;
  const still = proof?.previewUrl && token
    ? `${proof.previewUrl.startsWith("http") ? "" : getApiBase()}${proof.previewUrl}${proof.previewUrl.includes("?") ? "&" : "?"}token=${encodeURIComponent(token)}`
    : null;
  const risk = snap?.zones || [];
  const dense = det?.backend === "density-map";
  // spread of the count across the clip's bright frames (a spread, not an error bar)
  const counts = ((det?.timeline || []) as { count?: number; low_light?: boolean }[])
    .filter((t) => !t.low_light && typeof t.count === "number")
    .map((t) => t.count as number);
  const lo = counts.length > 1 ? Math.min(...counts) : null;
  const hi = counts.length > 1 ? Math.max(...counts) : null;

  if (!proof) {
    return (
      <div className="panel">
        <Empty
          title="No analysed footage yet"
          action={<Link href="/upload" className="btn-primary">Upload a video</Link>}
        >
          Detection evidence (boxes, track IDs or a density heatmap) appears here once a clip has been processed.
        </Empty>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <DetectionProofPlayer
        videoId={proof.videoId}
        annotatedUrl={proof.annotatedUrl}
        previewUrl={proof.previewUrl}
        maxCount={proof.maxCount}
        uniqueTracks={proof.uniqueTracks}
        filename={proof.filename}
        tall
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Peak count" value={(num("max_count") ?? proof.maxCount)?.toLocaleString() ?? "—"} tone="accent" sub="people in a frame" />
        <Kpi label="Avg count" value={num("avg_count") != null ? num("avg_count")!?.toFixed(0) : "—"} sub={showDark && !allDark ? `${(frames as number) - dark} bright frames` : undefined} />
        <Kpi label="Unique tracks" value={(num("unique_tracks") ?? proof.uniqueTracks)?.toLocaleString() ?? "—"} sub="track IDs" />
        <Kpi label="Frames" value={num("frames_processed")?.toLocaleString() ?? "—"} sub={showDark ? `${dark} too dark` : "processed"} />
        <Kpi label="Duration" value={num("duration_sec") != null ? `${num("duration_sec")!?.toFixed(1)}s` : "—"} />
        <Kpi label="Engine" value={<span className="text-lg" title={det?.engine}>{det?.engine || "—"}</span>} sub={det?.backend} />
      </div>

      {dense && (
        <div className="panel flex items-start gap-4 px-5 py-4">
          <div className="grid h-9 w-9 flex-none place-items-center rounded-full bg-[#0b414a] text-white" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8" /></svg>
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-semibold text-ink">Very dense crowd: these counts are estimates</div>
            <p className="mt-0.5 text-[13px] leading-relaxed text-mist">
              In a crowd this packed, the count can read too high, for example when trees or the background look like heads.
              {lo != null && hi != null && lo !== hi ? ` Across this clip the count went from about ${approx(lo)} to ${approx(hi)} people.` : ""}{" "}
              Use it to judge how crowded the area is, not as an exact headcount.
            </p>
          </div>
        </div>
      )}

      {showDark && (
        <div className="panel flex items-start gap-4 px-5 py-4">
          <div className="grid h-9 w-9 flex-none place-items-center rounded-full bg-[#0b414a] text-white" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-semibold text-ink">
              {allDark ? "This clip is too dark to count reliably" : `${dark} of ${frames} frames were too dark to count`}
            </div>
            <p className="mt-0.5 text-[13px] leading-relaxed text-mist">
              {allDark
                ? "People could not be seen in any frame, so these counts may be too low."
                : `People could not be seen in these frames (lights off or very low light). The average and zone averages use the other ${(frames as number) - dark} frames. The peak is unchanged.`}
            </p>
            {!allDark && lowFlags.length > 0 && (
              <>
                <div className="mt-3 flex h-[22px] items-end gap-[2px]" role="img" aria-label={`Brightness of each frame: ${dark} of ${frames} frames are marked too dark`}>
                  {lowFlags.map((d, i) => (
                    <div key={i} className="flex-1 rounded-[2px]" style={{ height: d ? 8 : 22, background: d ? "#d4d4d0" : "#0e6c78" }} />
                  ))}
                </div>
                <div className="mt-2 flex gap-4 text-[11px] text-mist">
                  <span className="inline-flex items-center gap-1.5"><span className="inline-block h-[10px] w-[10px] rounded-[2px]" style={{ background: "#0e6c78" }} />Counted</span>
                  <span className="inline-flex items-center gap-1.5"><span className="inline-block h-[10px] w-[10px] rounded-[2px]" style={{ background: "#d4d4d0" }} />Too dark, left out of averages</span>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      <div className="grid gap-5 xl:grid-cols-12">
        <Section title="Processing" hint="Metadata for this run" className="xl:col-span-4">
          <dl className="space-y-3 text-sm">
            {[
              ["File", proof.filename || "—"],
              ["Status", det?.status || (err ? "unavailable" : "loading…")],
              ["Run ID", det?.run_id ? det.run_id.slice(0, 8) : "—"],
              ["Video ID", proof.videoId.slice(0, 8)],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4">
                <dt className="text-mist">{k}</dt>
                <dd className="truncate font-mono text-ink">{v}</dd>
              </div>
            ))}
          </dl>
          {err && <p className="mt-3 text-xs text-signal-orange">{err}</p>}
        </Section>

        <Section title="Zone-wise detection" hint="Counts per zone across the clip" className="xl:col-span-8" flush>
          {Object.keys(zs).length ? (
            <div className="overflow-x-auto">
              <table className="data-table">
                <thead>
                  <tr><th>Zone</th><th className="text-right">Latest</th><th className="text-right">Peak</th><th className="text-right">Avg</th><th className="text-right">Density</th><th>Risk</th></tr>
                </thead>
                <tbody>
                  {Object.entries(zs).map(([code, z]) => {
                    const r = risk.find((x) => x.zone.code === code);
                    return (
                      <tr key={code}>
                        <td><span className="font-medium text-ink">{code}</span> <span className="text-mist">{r?.zone.name ?? z.name}</span></td>
                        <td className="text-right font-mono">{z.latest_count}</td>
                        <td className="text-right font-mono">{z.max_count}</td>
                        <td className="text-right font-mono">{z.avg_count?.toFixed(0)}</td>
                        <td className="text-right font-mono">{z.density?.toFixed(2)}</td>
                        <td>{r ? <BandBadge band={r.risk.band}>{r.risk.dcrs?.toFixed(0)}</BandBadge> : <span className="text-mist">—</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty title="No per-zone breakdown stored">The backend did not return zone counts for this run.</Empty>
          )}
        </Section>
      </div>

      <Section title="Evidence frame" hint="Annotated frame saved with this run (boxes or density heatmap)">
        {still ? (
          <img src={still} alt="Annotated evidence frame" className="mx-auto max-h-[560px] w-full rounded-lg border border-line object-contain" />
        ) : (
          <Empty title="No evidence frame">This run did not save a still frame.</Empty>
        )}
      </Section>
    </div>
  );
}

function num_(s: Record<string, unknown>, k: string): number | null {
  return typeof s[k] === "number" ? (s[k] as number) : null;
}

function approx(n: number): string {
  const step = n >= 1000 ? 100 : n >= 100 ? 10 : 1;
  return (Math.round(n / step) * step).toLocaleString();
}
