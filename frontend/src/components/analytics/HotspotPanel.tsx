"use client";

import { useEffect, useMemo, useState } from "react";
import { getApiBase } from "@/services/api";
import { getToken } from "@/services/auth";

type Props = {
  videoId?: string | null;
  annotatedUrl?: string | null;
  previewUrl?: string | null;
  maxCount?: number | null;
  uniqueTracks?: number | null;
  filename?: string | null;
  tall?: boolean;
};

/**
 * Prominent YOLO proof player: numbered boxes + people-in-frame banner.
 */
export function DetectionProofPlayer({
  videoId,
  annotatedUrl,
  previewUrl,
  maxCount,
  filename,
  tall = false,
}: Props) {
  const token = typeof window !== "undefined" ? getToken() : null;
  const [failed, setFailed] = useState(false);
  const bust = "v=h264";

  const withAuth = (url: string | null | undefined) => {
    if (!url || !token) return null;
    const base = url.startsWith("http") ? url : `${getApiBase()}${url}`;
    const join = base.includes("?") ? "&" : "?";
    return `${base}${join}token=${encodeURIComponent(token)}&${bust}`;
  };

  const annSrc = useMemo(() => withAuth(annotatedUrl || null), [annotatedUrl, token]);
  const posterSrc = useMemo(() => withAuth(previewUrl || null), [previewUrl, token]);

  useEffect(() => {
    setFailed(false);
  }, [annSrc]);

  if (!annSrc && !posterSrc) {
    return (
      <div className="panel flex min-h-[280px] flex-col items-center justify-center p-8 text-center">
        <h2 className="text-sm font-semibold text-ink">No analysed footage yet</h2>
        <p className="mt-1 max-w-md text-sm text-mist">
          Upload a CCTV clip in Video Upload. The annotated result (person boxes, or a density heatmap for
          dense crowds) appears here.
        </p>
        <a href="/upload" className="mt-4 rounded-lg bg-accent px-3 py-2 text-sm font-medium text-white hover:brightness-110">
          Upload a video
        </a>
      </div>
    );
  }

  const playable = !!annSrc && !failed;

  return (
    <div className="panel overflow-hidden p-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-ink">Latest analysed footage</h2>
          <p className="mt-0.5 truncate font-mono text-[11px] text-mist">{filename || "CCTV clip"}</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="chip">
            peak <b className="font-mono text-ink">{maxCount != null ? maxCount?.toLocaleString() : "—"}</b> people
          </span>
          <span className="chip hidden sm:inline-flex">
            red = packed · banner = count in frame
          </span>
        </div>
      </div>

      <div className="bg-black">
        {playable ? (
          <video
            key={annSrc}
            className={`mx-auto ${tall ? "max-h-[72vh]" : "max-h-[520px]"} w-full bg-black object-contain`}
            controls
            autoPlay
            muted
            loop
            playsInline
            preload="auto"
            poster={posterSrc || undefined}
            src={annSrc}
            onError={() => setFailed(true)}
          >
            <source src={annSrc} type="video/mp4" />
          </video>
        ) : (
          posterSrc && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={posterSrc} alt="Annotated frame" className={`mx-auto ${tall ? "max-h-[72vh]" : "max-h-[520px]"} w-full object-contain`} />
          )
        )}
      </div>

      {failed && (
        <p className="border-t border-line px-4 py-2 text-xs text-signal-orange">
          This browser could not play the clip, so the still frame is shown instead.
        </p>
      )}
    </div>
  );
}
