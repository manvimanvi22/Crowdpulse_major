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
  const num = (k: string) => (typeof s[k] === "number" ? (s[k] as number) : null);
  const token = typeof window !== "undefined" ? getToken() : null;
  const still = proof?.previewUrl && token
    ? `${proof.previewUrl.startsWith("http") ? "" : getApiBase()}${proof.previewUrl}${proof.previewUrl.includes("?") ? "&" : "?"}token=${encodeURIComponent(token)}`
    : null;
  const risk = snap?.zones || [];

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
        <Kpi label="Avg count" value={num("avg_count") != null ? num("avg_count")!?.toFixed(0) : "—"} />
        <Kpi label="Unique tracks" value={(num("unique_tracks") ?? proof.uniqueTracks)?.toLocaleString() ?? "—"} sub="track IDs" />
        <Kpi label="Frames" value={num("frames_processed")?.toLocaleString() ?? "—"} sub="processed" />
        <Kpi label="Duration" value={num("duration_sec") != null ? `${num("duration_sec")!?.toFixed(1)}s` : "—"} />
        <Kpi label="Engine" value={<span className="text-lg" title={det?.engine}>{det?.engine || "—"}</span>} sub={det?.backend} />
      </div>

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
          // eslint-disable-next-line @next/next/no-img-element
          <img src={still} alt="Annotated evidence frame" className="mx-auto max-h-[560px] w-full rounded-lg border border-line object-contain" />
        ) : (
          <Empty title="No evidence frame">This run did not save a still frame.</Empty>
        )}
      </Section>
    </div>
  );
}
