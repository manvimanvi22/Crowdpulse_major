"use client";

import { useConsole } from "@/components/console/ConsoleProvider";
import { Empty } from "@/components/console/ui";
import { Icon } from "@/components/console/icons";

export default function CamerasPage() {
  const { venue, loading } = useConsole();
  const cams = venue?.cameras || [];
  const active = cams.filter((c) => c.is_active).length;
  return (
    <div className="space-y-4">
      {cams.length > 0 && (
        <p className="text-sm text-mist">
          {active} of {cams.length} cameras active. Live video is not shown here, only each camera&rsquo;s stream settings.
        </p>
      )}
      {loading && !venue ? (
        <div className="panel"><Empty title="Loading cameras…" /></div>
      ) : cams.length ? (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {cams.map((c) => (
            <li key={c.id} className="panel p-3">
              <div className={`cam-face ${c.is_active ? "" : "off"}`}>
                <span className="chip">
                  <span className={`h-2 w-2 rounded-full ${c.is_active ? "bg-signal-green" : "bg-signal-red"}`} />
                  {c.is_active ? "Active" : "Inactive"}
                </span>
                <Icon name="camera" size={44} />
                <h2>{c.code}</h2>
              </div>
              <dl className="space-y-2 px-2 pb-2 pt-4 text-sm">
                <div className="flex justify-between gap-4"><dt className="text-mist">Edge node</dt><dd className="text-ink">{c.edge_node_id}</dd></div>
                <div className="flex justify-between gap-4"><dt className="text-mist">Frame rate</dt><dd className="text-ink">{c.fps} fps</dd></div>
                <div className="flex justify-between gap-4"><dt className="shrink-0 text-mist">Stream</dt><dd className="min-w-0 truncate font-mono text-xs text-ink" title={c.stream_url}>{c.stream_url}</dd></div>
              </dl>
            </li>
          ))}
        </ul>
      ) : (
        <div className="panel">
          <Empty title="No cameras registered">Cameras added to this venue are listed here with their status and stream settings.</Empty>
        </div>
      )}
    </div>
  );
}
