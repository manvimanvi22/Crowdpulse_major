"use client";

import { ReactNode, useEffect, useRef, useState } from "react";
import { AnalysisResult } from "@/components/cameras/AnalysisResult";
import { Section } from "@/components/console/ui";
import { ApiError, LiveStatus, sendWebcamPictures } from "@/services/api";

const PICTURES = 6; // sent together as one piece, like a short clip
const GAP_MS = 1000; // between pictures

type Result = NonNullable<LiveStatus["result"]>;

function cameraProblem(e: unknown): string {
  const name = e instanceof DOMException ? e.name : "";
  if (name === "NotAllowedError" || name === "SecurityError")
    return "The camera is blocked. Click the camera icon in the browser's address bar, allow it, then try again.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No webcam was found on this computer.";
  if (name === "NotReadableError") return "The webcam is being used by another app. Close it and try again.";
  return "The webcam could not be opened.";
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Opens the webcam of the computer the operator is using and keeps analysing it. */
export function WebcamMonitor({ areaM2, alerts, onStop }: { areaM2: number | null; alerts: ReactNode; onStop: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [step, setStep] = useState<"opening" | "taking" | "analysing">("opening");
  const [result, setResult] = useState<Result | null>(null);
  const [updatedAt, setUpdatedAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [trouble, setTrouble] = useState<string | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    let alive = true;
    let stream: MediaStream | null = null;

    const take = async (): Promise<Blob[]> => {
      const el = video.current!;
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 1280 / Math.max(el.videoWidth, el.videoHeight));
      canvas.width = Math.round(el.videoWidth * scale);
      canvas.height = Math.round(el.videoHeight * scale);
      const out: Blob[] = [];
      for (let i = 0; i < PICTURES && alive; i++) {
        canvas.getContext("2d")!.drawImage(el, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.85));
        if (blob) out.push(blob);
        if (i < PICTURES - 1) await wait(GAP_MS);
      }
      return out;
    };

    (async () => {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        setProblem("The webcam only works on a secure (https) website, or on localhost.");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      } catch (e) {
        if (alive) setProblem(cameraProblem(e));
        return;
      }
      if (!alive) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const el = video.current!;
      el.srcObject = stream;
      await el.play().catch(() => undefined);
      await wait(1500); // the first pictures are often dark

      while (alive) {
        setStep("taking");
        const pictures = await take();
        if (!alive) break;
        if (!pictures.length) {
          await wait(2000);
          continue;
        }
        setStep("analysing");
        try {
          const next = await sendWebcamPictures(pictures, areaM2);
          if (!alive) break;
          setResult(next);
          setUpdatedAt(Date.now());
          setTrouble(null);
        } catch (e) {
          if (!alive) break;
          if (e instanceof ApiError && e.status === 409) {
            await wait(3000); // the server is still busy with the last set
            continue;
          }
          setTrouble(e instanceof ApiError ? e.message : "Something went wrong. Trying again…");
          await wait(3000);
        }
      }
    })();

    return () => {
      alive = false;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [areaM2]);

  const ago = updatedAt ? Math.max(0, Math.round((now - updatedAt) / 1000)) : 0;
  const message = problem
    ? problem
    : step === "opening"
      ? "Opening the webcam. If your browser asks, choose Allow."
      : result
        ? `● Live. Result updated ${ago} ${ago === 1 ? "second" : "seconds"} ago`
        : step === "taking"
          ? "● Live. Taking the first pictures…"
          : "● Live. Analysing the first pictures…";

  return (
    <div className="grid items-start gap-5 xl:grid-cols-12">
      <div className="min-w-0 space-y-5 xl:col-span-7">
        <Section title="This computer's webcam" hint="Live CCTV">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm" aria-live="polite">
            <span className={`font-semibold ${problem ? "text-signal-orange" : step === "opening" ? "text-signal-orange" : "text-signal-green"}`}>
              {message}
            </span>
            <button type="button" className="btn-ghost btn-sm" onClick={onStop}>
              {problem ? "Back" : "Stop webcam"}
            </button>
          </div>
          <video ref={video} muted playsInline className={`w-full rounded-lg bg-black ${problem ? "hidden" : ""}`} />
          {trouble && <p className="notice notice-error mt-3">{trouble}</p>}
        </Section>
        {result && <AnalysisResult result={result} />}
      </div>
      <div className="space-y-5 xl:col-span-5">{alerts}</div>
    </div>
  );
}
