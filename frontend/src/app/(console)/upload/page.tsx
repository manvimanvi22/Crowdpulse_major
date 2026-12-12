"use client";

import { useState } from "react";
import { LiveCameraPanel } from "@/components/cameras/LiveCameraPanel";
import { useConsole } from "@/components/console/ConsoleProvider";
import { VideoUploadPanel } from "@/components/cameras/VideoUploadPanel";

export default function UploadPage() {
  const { onTwinInvalidate, onDetectionReady } = useConsole();
  const [tab, setTab] = useState<"recording" | "live">("recording");
  const tabs = [
    ["recording", "Upload a recording"],
    ["live", "Live CCTV"],
  ] as const;
  return (
    <div>
      <div className="mb-5 inline-flex gap-1 rounded-full bg-soft p-1 text-sm font-semibold">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={tab === key}
            onClick={() => setTab(key)}
            className={`rounded-full px-5 py-2 ${tab === key ? "bg-[rgb(var(--c-accent))] text-white" : "text-mist"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {/* the upload panel stays mounted so a running analysis is not lost when switching tabs */}
      <div className={tab === "recording" ? "" : "hidden"}>
      <VideoUploadPanel
        onTwinInvalidate={onTwinInvalidate}
        onDetectionReady={(info) =>
          onDetectionReady({
            videoId: info.videoId,
            annotatedUrl: info.annotatedUrl,
            previewUrl: info.previewUrl,
            maxCount: info.maxCount,
            uniqueTracks: info.uniqueTracks,
            filename: info.filename,
          })
        }
      />
      </div>
      {tab === "live" && <LiveCameraPanel />}
    </div>
  );
}
