import { useSyncExternalStore } from "react";
import type { DetectionResult } from "@/services/api";

export type JobToast = { id: number; title: string; body: string; tone: "ok" | "warn" | "bad" };

export type JobPhase = "idle" | "upload" | "analyze" | "detect" | "pipeline";

export type UploadJobState = {
  busy: boolean;
  phase: JobPhase;
  message: string | null;
  warning: string | null;
  error: string | null;
  lastResult: DetectionResult | null;
  /** a job finished while the Video Upload page was not open */
  unseen: boolean;
  /** banner shown inside the app when a job ends while you are on another page */
  toast: JobToast | null;
  /** Mac notification permission: unsupported | default | granted | denied */
  notify: "unsupported" | "default" | "granted" | "denied";
  /** show the small "turn on notifications" message */
  ask: boolean;
};

// Lives outside React, so it survives moving between pages. The analysis request keeps running in the
// browser and writes its result here, even when the Video Upload page is not on screen.
let state: UploadJobState = {
  busy: false,
  phase: "idle",
  message: null,
  warning: null,
  error: null,
  lastResult: null,
  unseen: false,
  toast: null,
  notify: "default",
  ask: false,
};
let viewers = 0;
let toastSeq = 0;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

export function patchJob(p: Partial<UploadJobState>) {
  state = { ...state, ...p };
  emit();
}

/** Call when a job ends (done or failed). */
export function finishJob() {
  state = { ...state, busy: false, phase: "idle", unseen: viewers === 0 };
  emit();
}

/** The Video Upload page calls this while it is on screen. */
export function registerViewer(): () => void {
  viewers += 1;
  if (state.unseen) patchJob({ unseen: false });
  return () => {
    viewers = Math.max(0, viewers - 1);
  };
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useUploadJob(): UploadJobState {
  return useSyncExternalStore(subscribe, () => state, () => state);
}

const BAND_LABEL: Record<string, string> = { green: "Low", yellow: "Elevated", orange: "High", red: "Critical" };

function readPermission(): UploadJobState["notify"] {
  if (typeof window === "undefined" || !("Notification" in window) || !window.isSecureContext) return "unsupported";
  return Notification.permission as UploadJobState["notify"];
}

export function refreshNotifyPermission() {
  const v = readPermission();
  if (v !== state.notify) patchJob({ notify: v });
}

/** Ask for permission. Call this from a click. */
export async function requestNotifyPermission() {
  try {
    if (readPermission() === "default") {
      await new Promise<void>((resolve) => {
        const r = Notification.requestPermission(() => resolve());
        if (r && typeof (r as Promise<unknown>).then === "function") (r as Promise<unknown>).then(() => resolve());
      });
    }
  } catch {
    /* notifications are optional */
  }
  refreshNotifyPermission();
}

function nativeNotify(title: string, body: string) {
  try {
    if (readPermission() === "granted") {
      const n = new Notification("CrowdPulse", { body: `${title}\n${body}`, tag: "crowdpulse-analysis" });
      n.onclick = () => {
        window.focus();
        window.location.assign("/");
        n.close();
      };
    }
  } catch {
    /* ignore */
  }
}

function announce(title: string, body: string, tone: JobToast["tone"]) {
  if (typeof window === "undefined") return;
  const focused = document.visibilityState === "visible" && document.hasFocus();
  if (!focused) nativeNotify(title, body);
  if (document.visibilityState === "visible") {
    toastSeq += 1;
    patchJob({ toast: { id: toastSeq, title, body, tone } });
  }
}

/** The person opened the result: clear the banner and the sidebar note. */
export function openResult() {
  patchJob({ toast: null, unseen: false });
}

const ASK_KEY = "cp_notify_ask_until";
const SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;

/** Call once when the console opens: shows the soft "turn on notifications" message if it makes sense. */
export function initNotifyAsk() {
  refreshNotifyPermission();
  if (state.notify !== "default") return;
  try {
    const until = Number(localStorage.getItem(ASK_KEY) || 0);
    if (until > Date.now()) return;
  } catch {
    /* storage unavailable: still ask */
  }
  patchJob({ ask: true });
}

export function snoozeNotifyAsk() {
  try {
    localStorage.setItem(ASK_KEY, String(Date.now() + SNOOZE_MS));
  } catch {
    /* ignore */
  }
  patchJob({ ask: false });
}

export async function acceptNotifyAsk() {
  patchJob({ ask: false });
  await requestNotifyPermission();
  if (state.notify === "default") snoozeNotifyAsk(); // closed the browser box without choosing
}

export function dismissToast() {
  if (state.toast) patchJob({ toast: null });
}

export function announceDone(result: DetectionResult) {
  const name = result.video?.original_filename || "your clip";
  const people = Math.round(result.summary?.max_count ?? 0);
  const band = BAND_LABEL[String(result.peak_band)];
  announce(`Analysis finished: ${name}`, `Peak ${people} people.${band ? ` Risk: ${band}.` : ""} Click to open.`, band && band !== "Low" ? "warn" : "ok");
}

export function announceFailed(message: string) {
  const first = (message.split(/(?<=[.!?])\s/)[0] || message).slice(0, 90);
  announce("Analysis could not finish", `${first} Click to open.`, "bad");
}
