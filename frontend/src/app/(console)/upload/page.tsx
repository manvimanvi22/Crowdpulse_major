"use client";

import { useConsole } from "@/components/console/ConsoleProvider";
import { VideoUploadPanel } from "@/components/cameras/VideoUploadPanel";

export default function UploadPage() {
  const { onTwinInvalidate, onDetectionReady } = useConsole();
  return (
    <div className="mx-auto max-w-4xl">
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
  );
}
