import { useSyncExternalStore } from "react";
import type { DetectionResult } from "@/services/api";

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
};
let viewers = 0;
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
