"use client";

import { useEffect, useState } from "react";
import { fetchVideos, TwinAlert, VideoAsset } from "@/services/api";
import { Empty } from "@/components/console/ui";

type Row = { key: string; at: number; what: string; detail: string };

/** The API stores times in UTC but does not always say so. */
const toMillis = (s?: string | null) => (s ? Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s}Z`) || 0 : 0);

/** Latest uploads and operator decisions, newest first. */
export function RecentActivity({ alerts }: { alerts: TwinAlert[] }) {
  const [videos, setVideos] = useState<VideoAsset[]>([]);

  useEffect(() => {
    let alive = true;
    const load = () =>
      fetchVideos()
        .then((v) => alive && setVideos(v))
        .catch(() => {
          /* the console banner already reports an unreachable backend */
        });
    load();
    const id = window.setInterval(load, 10000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, []);

  const rows: Row[] = [
    ...videos.map((v) => ({ key: v.id, at: toMillis(v.created_at), what: "Footage added", detail: `${v.original_filename} (${v.status})` })),
    ...alerts.flatMap((a) =>
      (a.actions || [])
        .filter((x) => x.status && x.status !== "pending")
        .map((x) => ({
          key: `${a.id}:${x.action_type}`,
          at: (x.acked_at || 0) * 1000,
          what: x.status === "accepted" ? "Action accepted" : x.status === "dismissed" ? "Action dismissed" : "Action done",
          detail: `Zone ${a.zone_code}: ${x.title}`,
        })),
    ),
  ]
    .sort((a, b) => b.at - a.at)
    .slice(0, 5);

  if (!rows.length) return <Empty title="No activity yet">Uploads and decisions are listed here.</Empty>;

  return (
    <ul className="divide-y divide-line">
      {rows.map((r) => (
        <li key={r.key} className="grid grid-cols-[auto_1fr] items-baseline gap-x-4 gap-y-0.5 px-4 py-3 sm:grid-cols-[7.5rem_9rem_1fr] sm:px-5">
          <span className="text-xs text-mist">
            {r.at ? new Date(r.at).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—"}
          </span>
          <span className="text-sm font-semibold text-ink">{r.what}</span>
          <span className="col-span-2 min-w-0 truncate text-sm text-mist sm:col-span-1" title={r.detail}>
            {r.detail}
          </span>
        </li>
      ))}
    </ul>
  );
}
