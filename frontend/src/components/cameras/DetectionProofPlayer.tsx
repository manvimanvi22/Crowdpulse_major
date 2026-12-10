"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Empty, Section } from "@/components/console/ui";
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
      <Section title="Latest footage" className="h-full">
        <Empty
          title="No analysed footage yet"
          action={
            <Link href="/upload" className="btn-primary">
              Upload a clip
            </Link>
          }
        >
          The annotated video, with person boxes or a density heatmap, appears here.
        </Empty>
      </Section>
    );
  }

  const playable = !!annSrc && !failed;
  const size = `mx-auto w-full object-contain ${tall ? "max-h-[70vh]" : "max-h-[460px]"}`;

  return (
    <Section
      title="Latest footage"
      hint={<span className="break-all">{filename || "CCTV clip"}</span>}
      className="h-full"
      flush
      action={
        <span className="chip">
          Peak <b className="text-ink">{maxCount != null ? maxCount.toLocaleString() : "—"}</b> people
        </span>
      }
    >
      <div className="flex h-full items-center bg-black">
        {playable ? (
          <video
            key={annSrc}
            className={`aspect-video ${size}`}
            controls
            autoPlay
            muted
            loop
            playsInline
            preload="auto"
            poster={posterSrc || undefined}
            src={annSrc}
            onError={() => setFailed(true)}
          />
        ) : (
          posterSrc && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={posterSrc} alt="Annotated frame" className={size} />
          )
        )}
      </div>
      {failed && (
        <p className="border-t border-line px-4 py-2 text-xs text-signal-orange">
          This browser could not play the clip, so the still frame is shown instead.
        </p>
      )}
    </Section>
  );
}
