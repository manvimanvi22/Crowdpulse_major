import { clearSession, getToken, type AuthUser } from "@/services/auth";

export type RiskBand = "green" | "yellow" | "orange" | "red" | "unmonitored";

export type RiskContribution = {
  feature: string;
  label?: string;
  value: number;
  weight?: number;
  contribution: number;
};

export type RiskExplanationPayload = {
  narrative: string;
  contributions?: RiskContribution[];
  top_labels?: string[];
};

export type TwinZoneCard = {
  zone: {
    id: string;
    code: string;
    name: string;
    polygon: number[][];
    exits: string[];
    area_m2?: number;
    capacity?: number;
  };
  metrics: {
    count: number;
    density: number;
    mean_speed: number;
    opposing_flow: number;
  };
  risk: {
    dcrs: number;
    band: RiskBand;
  };
  explanation: RiskExplanationPayload;
  forecast_density: Record<string, number>;
};

export type ActionStatus = "pending" | "accepted" | "dismissed" | "executed";

export type TwinAction = {
  action_type: string;
  title: string;
  priority?: number;
  confidence?: number;
  status?: ActionStatus | string;
  acked_by?: string;
  acked_by_name?: string;
  acked_at?: number;
};

export type TwinAlert = {
  id: string;
  zone_code: string;
  dcrs: number;
  band?: string;
  explanation: string | RiskExplanationPayload;
  actions: TwinAction[];
  rationale: string;
  queue_status?: string;
};

export type TwinSnapshot = {
  venue: { id?: string; name: string; timezone?: string; cameras?: Camera[] };
  zones: TwinZoneCard[];
  alerts: TwinAlert[];
  generated_at?: number;
  peak_dcrs?: number;
  peak_zone?: string;
  peak_band?: string;
};

export type Camera = {
  id: string;
  code: string;
  stream_url: string;
  fps: number;
  edge_node_id: string;
  is_active: boolean;
};

export type Venue = {
  id: string;
  name: string;
  timezone: string;
  location?: string;
  zones: Array<{
    id: string;
    code: string;
    name: string;
    area_m2: number;
    capacity: number;
    exits: string[];
  }>;
  cameras: Camera[];
};

export type HealthStatus = {
  status: string;
  service: string;
  version: string;
  database?: { ok: boolean; venues: number };
};

export class ApiError extends Error {
  constructor(
    message: string,
    public status?: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8001";

function apiUnreachableMessage(): string {
  return `Cannot reach CrowdPulse API at ${API}. Is the backend running?`;
}

function authHeaders(init?: HeadersInit): HeadersInit {
  const token = getToken();
  const base: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (token) base.Authorization = `Bearer ${token}`;
  return { ...base, ...(init || {}) };
}

function handleUnauthorized(status: number): void {
  if (status === 401 && typeof window !== "undefined") {
    clearSession();
    if (!window.location.pathname.startsWith("/login")) {
      window.location.href = "/login";
    }
  }
}

async function request<T>(path: string, init?: RequestInit, timeoutMs = 60_000): Promise<T> {
  let res: Response;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    res = await fetch(`${API}${path}`, {
      ...init,
      signal: controller.signal,
      cache: "no-store",
      headers: authHeaders(init?.headers),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new ApiError(`Request timed out talking to ${API}`);
    }
    throw new ApiError(apiUnreachableMessage());
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    handleUnauthorized(res.status);
    let detail = `API ${path} failed`;
    try {
      const body = await res.json();
      if (typeof body.detail === "string") detail = body.detail;
    } catch {
      /* ignore */
    }
    throw new ApiError(detail, res.status);
  }
  return res.json() as Promise<T>;
}

export function getApiBase(): string {
  return API;
}

export async function fetchHealth(): Promise<HealthStatus> {
  // Health stays public (no auth header required, but sending token is fine)
  let res: Response;
  try {
    res = await fetch(`${API}/health`, { cache: "no-store" });
  } catch {
    throw new ApiError(apiUnreachableMessage());
  }
  if (!res.ok) throw new ApiError("API /health failed", res.status);
  return res.json();
}

export async function fetchDemoVenue(): Promise<Venue> {
  return request<Venue>("/api/v1/venues/demo");
}

export type VenueUpdate = {
  name: string;
  location: string;
  timezone: string;
  zones: Array<{ id: string; name: string; area_m2: number; capacity: number }>;
  cameras: Array<{ id: string; is_active: boolean }>;
};

export async function updateVenue(body: VenueUpdate): Promise<Venue> {
  return request<Venue>("/api/v1/venues/demo", { method: "PATCH", body: JSON.stringify(body) });
}

export type ProfileUpdate = { full_name: string; organization: string; unit: string };

export async function updateProfile(body: ProfileUpdate): Promise<AuthUser> {
  return request<AuthUser>("/api/v1/auth/me", { method: "PATCH", body: JSON.stringify(body) });
}

export async function fetchTwinSnapshot(): Promise<TwinSnapshot> {
  return request<TwinSnapshot>("/api/v1/twin/snapshot");
}

export type WhatIfZoneRisk = {
  before?: number;
  zone_code: string;
  dcrs: number;
  band?: string;
  density?: number;
  exit_pressure?: number;
  forecast_density?: number;
  exits_effective?: string[];
  exits?: string[];
  low?: number;
  high?: number;
  trend_pct?: number;
};

export type WhatIfExplanation = {
  zone_code: string;
  before: number;
  after: number;
  band: string;
  headline: string;
  causes: string[];
  summary: string;
  drivers: { label: string; detail: string; share: number; feature: string }[];
  people: number;
  density: number;
};

export type TimelinePoint = { minute: number; people: number; density: number; score: number; band: string };

export type WhatIfResult = {
  narrative: string;
  timeline?: Record<string, TimelinePoint[]>;
  learning?: { active?: boolean; clips?: number; samples?: number; error_model?: number | null; error_baseline?: number | null; reason?: string };
  explanations?: WhatIfExplanation[];
  scenario?: { name?: string; horizon_minutes?: number; close_exits?: string[] };
  confidence?: "low" | "medium" | "high";
  confidence_reason?: string;
  assumptions?: string[];
  predicted_peak_dcrs: number;
  baseline_peak_dcrs?: number;
  dcrs_delta?: number;
  congested_zones?: string[];
  zone_risks?: WhatIfZoneRisk[];
  options?: { title: string; peak: number; band: string; zone: string }[];
  recommended_actions?: TwinAction[];
  simulation_id?: string;
  persisted?: boolean;
};

export async function runWhatIf(body: {
  name: string;
  close_exits?: string[];
  rainfall_mm_h?: number;
  vip_zone?: string | null;
  hold_ingress?: boolean;
  horizon_minutes?: number;
}): Promise<WhatIfResult> {
  return request<WhatIfResult>("/api/v1/simulation/what-if", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export type GateWidths = { default_width_m: number; exits: { name: string; width_m: number | null }[] };

export async function getGateWidths(): Promise<GateWidths> {
  return request<GateWidths>("/api/v1/simulation/gate-widths");
}

export async function saveGateWidths(widths: Record<string, number>): Promise<{ saved: Record<string, number> }> {
  return request<{ saved: Record<string, number> }>("/api/v1/simulation/gate-widths", {
    method: "PUT",
    body: JSON.stringify({ widths }),
  });
}

export type ForecastAccuracy = {
  matched: number;
  predictions_waiting: number;
  mean_error: number | null;
  within_10: number | null;
};

export async function getForecastAccuracy(): Promise<ForecastAccuracy> {
  return request<ForecastAccuracy>("/api/v1/simulation/accuracy");
}

export type ReportFacts = {
  venue: string;
  generated_at: number;
  headline: string;
  summary: string;
  peak: { risk: number | null; zone: string | null; band: string | null; band_word: string | null };
  totals: { clips: number; most_people: number; unique_people: number | null; events: number };
  clips: {
    name: string;
    zones: string[];
    duration_sec: number | null;
    frames: number;
    max_count: number;
    unique_tracks: number | null;
    busiest_time: string | null;
    peak_risk: number | null;
    peak_zone: string | null;
    peak_band: string | null;
  }[];
  zones: { zone: string; dcrs: number; band: string; density: number | null; mean_speed: number | null; opposing_flow: number | null; clip: string }[];
  zones_not_analysed: string[];
  hotspots: string[];
  chart: { clip: string; points: { t: number; count: number }[]; busiest: { count: number; time: string; t: number }; length: string } | null;
  events: { time: string; text: string }[];
  guidance: string[];
};

export type IncidentReportResult = {
  id?: string | null;
  markdown: string;
  format?: string;
  source?: "ollama" | "template" | "analysis" | string;
  facts?: ReportFacts | null;
  persisted?: boolean;
  generated_at?: number;
  context?: {
    event_name?: string;
    venue_name?: string;
    peak_dcrs?: number;
    peak_zone?: string;
    peak_band?: string;
    hotspot_zones?: string[];
  };
};

export async function generateReport(body?: {
  event_name?: string;
  venue_name?: string;
  use_live_twin?: boolean;
}): Promise<IncidentReportResult> {
  return request<IncidentReportResult>("/api/v1/reports/incident", {
    method: "POST",
    body: JSON.stringify({ use_live_twin: true, ...(body || {}) }),
  });
}

export type HotspotRow = {
  rank: number;
  zone_code: string;
  zone_name: string;
  /** share of analysed time spent at Orange risk or higher, 0 to 1 */
  hot_share: number;
  avg_dcrs: number;
  peak_dcrs: number;
  band: string;
  runs: number;
  frames: number;
  recommendation: string;
};

export type TrendPoint = {
  t: number;
  count: number;
  density: number | null;
  dcrs: number | null;
  band: string | null;
  dark: boolean;
};

export type TrendSummary = {
  frames: number;
  dark_frames: number;
  peak_dcrs: number | null;
  peak_band?: string | null;
  peak_t?: number | null;
  peak_count: number | null;
  hot_share: number;
  hot_seconds: number;
  avg_dcrs: number | null;
};

export type TrendResponse = {
  source: "detection_run" | "live" | "none";
  zone_code: string | null;
  zone_name?: string;
  run_id?: string;
  clip_name?: string;
  zones: { code: string; name: string; peak_dcrs: number | null }[];
  runs: { id: string; name: string; created_at: string | null; live?: boolean }[];
  reported?: { dcrs: number | null; band: string | null } | null;
  summary?: TrendSummary;
  points: TrendPoint[];
  step_seconds?: number;
};

export async function fetchHotspots() {
  return request<{ hotspots: HotspotRow[]; count: number; runs_used: number }>("/api/v1/analytics/hotspots");
}

export async function clearAnalytics() {
  return request<{ ok: boolean }>("/api/v1/analytics/clear", { method: "POST" });
}

export async function fetchTrends(zone?: string, runId?: string) {
  const q = new URLSearchParams();
  if (zone) q.set("zone", zone);
  if (runId) q.set("run_id", runId);
  const qs = q.toString();
  return request<TrendResponse>(`/api/v1/analytics/trends${qs ? `?${qs}` : ""}`);
}

export type VideoAsset = {
  id: string;
  venue_id?: string | null;
  original_filename: string;
  stored_filename: string;
  content_type: string;
  size_bytes: number;
  source: string;
  status: string;
  notes?: string | null;
  created_at?: string | null;
  has_preview?: boolean;
  peak_count?: number | null;
  peak_risk?: number | null;
  peak_band?: string | null;
  duration_s?: number | null;
  width?: number | null;
  height?: number | null;
};

export async function fetchVideos(): Promise<VideoAsset[]> {
  return request<VideoAsset[]>("/api/v1/videos/");
}

/** Remove a clip that never finished. Clips with finished results are refused by the server. */
export async function deleteVideo(id: string): Promise<{ ok: boolean }> {
  return request<{ ok: boolean }>(`/api/v1/videos/${id}`, { method: "DELETE" });
}

export async function uploadVideo(file: File, notes?: string): Promise<VideoAsset> {
  const form = new FormData();
  form.append("file", file);
  if (notes) form.append("notes", notes);

  const token = getToken();
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20 * 60 * 1000);
  let res: Response;
  try {
    res = await fetch(`${API}/api/v1/videos/upload`, {
      method: "POST",
      body: form,
      headers,
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new ApiError("Upload timed out. Try a shorter clip or a smaller MP4.");
    }
    throw new ApiError(apiUnreachableMessage());
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    handleUnauthorized(res.status);
    let detail = `Upload failed (${res.status})`;
    try {
      const body = await res.json();
      detail = body.detail || detail;
    } catch {
      /* ignore */
    }
    throw new ApiError(detail, res.status);
  }
  return res.json();
}

export async function queueVideo(videoId: string): Promise<VideoAsset> {
  return request<VideoAsset>(`/api/v1/videos/${videoId}/queue`, { method: "POST" });
}

export type DetectionResult = {
  ok?: boolean;
  video: { id: string; status: string; original_filename: string };
  run_id: string;
  engine: string;
  backend: string;
  tracker?: string;
  empty_detections?: boolean;
  warning?: string | null;
  summary: {
    max_count: number;
    avg_count: number;
    frames_processed: number;
    fps: number;
    duration_sec: number;
    unique_tracks?: number;
    zone_summary?: Record<
      string,
      {
        zone_id: string;
        name: string;
        latest_count: number;
        max_count: number;
        avg_count: number;
        density: number;
        mean_speed?: number;
      }
    >;
  };
  zone_summary?: Record<
    string,
    {
      zone_id: string;
      name: string;
      latest_count: number;
      max_count: number;
      avg_count: number;
      density: number;
      mean_speed?: number;
      opposing_flow?: number;
      congestion_index?: number;
      abnormal_motion?: number;
      exit_pressure?: number;
    }
  >;
  zone_analytics?: Record<string, Record<string, number>>;
  risk_by_zone?: Record<
    string,
    {
      zone_id: string;
      dcrs: number;
      band: RiskBand | string;
      count?: number;
      density?: number;
      mean_speed?: number;
      opposing_flow?: number;
      exit_pressure?: number;
      explanation?: string;
    }
  >;
  peak_dcrs?: number;
  peak_zone?: string;
  peak_band?: RiskBand | string;
  annotated_url?: string | null;
  preview_url?: string | null;
  alerts?: Array<{
    id: string;
    zone_code: string;
    dcrs: number;
    band: string;
    explanation?: string;
  }>;
  timeline: Array<{
    frame_index: number;
    time_sec: number;
    count: number;
    avg_confidence: number;
    zone_counts?: Record<string, number>;
    active_tracks?: number;
    mean_speed?: number;
    opposing_flow?: number;
  }>;
};

export async function processVideo(videoId: string): Promise<DetectionResult> {
  return request<DetectionResult>(`/api/v1/videos/${videoId}/process`, { method: "POST" }, 20 * 60 * 1000);
}

export type PipelineResult = DetectionResult & {
  ok: boolean;
  pipeline: string;
  stages: Array<Record<string, unknown>>;
  elapsed_ms: number;
  flow: string[];
  twin?: TwinSnapshot;
};

export async function runPipeline(body?: {
  video_id?: string;
  sample_filename?: string;
  use_latest_upload?: boolean;
  frame_stride?: number;
  max_frames?: number;
  include_twin?: boolean;
  visible_area_m2?: number;
}): Promise<PipelineResult> {
  return request<PipelineResult>("/api/v1/pipeline/run", {
    method: "POST",
    body: JSON.stringify(body || {}),
  }, 20 * 60 * 1000);
}

export async function fetchDetections(videoId: string): Promise<{
  video_id: string;
  run_id: string;
  engine: string;
  backend: string;
  status: string;
  summary?: Record<string, unknown> & {
    annotated_url?: string;
    preview_url?: string;
    max_count?: number;
    unique_tracks?: number;
  };
  annotated_url?: string | null;
  preview_url?: string | null;
  timeline?: unknown[];
}> {
  return request(`/api/v1/videos/${videoId}/detections`);
}

export async function fetchDetectorStatus() {
  return request<{ engine: string; backend: string }>("/api/v1/videos/detector/status");
}

export type AckResult = {
  ok: boolean;
  persisted?: boolean;
  action: TwinAction;
  alert: TwinAlert;
  operator?: { username: string; full_name: string; role: string };
};

export async function ackAction(body: {
  alert_id: string;
  action_type: string;
  status: "accepted" | "dismissed" | "executed";
}): Promise<AckResult> {
  return request<AckResult>("/api/v1/decisions/ack", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

/* ---- Live CCTV ---- */

export type LiveCamera = {
  id: string;
  name: string;
  address: string;
  username: string;
  area_m2: number | null;
};

export type LiveCameraInput = Omit<LiveCamera, "id"> & { password: string };

/** The parts of an analysis that the result block shows. */
export type AnalysisData = Pick<
  DetectionResult,
  "backend" | "zone_summary" | "risk_by_zone" | "peak_zone" | "peak_band" | "peak_dcrs" | "annotated_url" | "preview_url" | "timeline"
> & { summary: Pick<DetectionResult["summary"], "zone_summary"> };

export type LiveStatus = {
  state: "stopped" | "connecting" | "live" | "reconnecting";
  message: string | null;
  camera: LiveCamera | null;
  result: (AnalysisData & { age_seconds: number; seconds_per_update: number }) | null;
};

export const fetchLiveCameras = () => request<LiveCamera[]>("/api/v1/live/cameras");
export const saveLiveCamera = (body: LiveCameraInput) =>
  request<LiveCamera>("/api/v1/live/cameras", { method: "POST", body: JSON.stringify(body) });
export const deleteLiveCamera = (id: string) =>
  request<{ ok: boolean }>(`/api/v1/live/cameras/${id}`, { method: "DELETE" });
export const testLiveCamera = (body: LiveCameraInput) =>
  request<{ ok: boolean; message: string }>("/api/v1/live/test", { method: "POST", body: JSON.stringify(body) }, 30_000);
export const startLive = (id: string) => request<LiveStatus>(`/api/v1/live/start/${id}`, { method: "POST" });
export const stopLive = () => request<LiveStatus>("/api/v1/live/stop", { method: "POST" });
export const fetchLiveStatus = () => request<LiveStatus>("/api/v1/live/status");

/** The camera picture needs the login token, so it is fetched rather than linked. */
export async function fetchLiveFrame(): Promise<Blob | null> {
  const res = await fetch(`${API}/api/v1/live/frame`, { cache: "no-store", headers: authHeaders() });
  return res.status === 200 ? res.blob() : null;
}

/** Pictures from the webcam of the computer in use, sent as a set and analysed like an uploaded video. */
export async function sendWebcamPictures(
  pictures: Blob[],
  areaM2: number | null,
): Promise<NonNullable<LiveStatus["result"]>> {
  const form = new FormData();
  pictures.forEach((blob, i) => form.append("pictures", blob, `picture${i}.jpg`));
  if (areaM2) form.append("area_m2", String(areaM2));
  const token = getToken();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10 * 60 * 1000);
  let res: Response;
  try {
    res = await fetch(`${API}/api/v1/live/browser/pictures`, {
      method: "POST",
      body: form,
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw new ApiError("The server took too long to answer.");
    throw new ApiError(apiUnreachableMessage());
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    handleUnauthorized(res.status);
    let detail = `Webcam pictures were not accepted (${res.status})`;
    try {
      const body = await res.json();
      if (typeof body.detail === "string") detail = body.detail;
    } catch {
      /* ignore */
    }
    throw new ApiError(detail, res.status);
  }
  return res.json();
}
