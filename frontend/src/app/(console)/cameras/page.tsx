"use client";

import { useConsole } from "@/components/console/ConsoleProvider";
import { Empty, Section } from "@/components/console/ui";

export default function CamerasPage() {
  const { venue, loading } = useConsole();
  const cams = venue?.cameras || [];
  const active = cams.filter((c) => c.is_active).length;
  return (
    <Section
      title="Registered cameras"
      hint={cams.length ? `${active} of ${cams.length} active · stream metadata only, no live feeds are proxied here` : undefined}
      flush
    >
      {loading && !venue ? (
        <Empty title="Loading cameras…" />
      ) : cams.length ? (
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr><th>Camera</th><th>Status</th><th>Edge node</th><th className="text-right">FPS</th><th>Stream</th></tr>
            </thead>
            <tbody>
              {cams.map((c) => (
                <tr key={c.id}>
                  <td><span className="font-medium text-ink">{c.code}</span><div className="font-mono text-[11px] text-mist">{c.id.slice(0, 8)}</div></td>
                  <td>
                    <span className={`inline-flex items-center gap-1.5 text-xs ${c.is_active ? "text-signal-green" : "text-signal-red"}`}>
                      <span className={`h-1.5 w-1.5 rounded-full ${c.is_active ? "bg-signal-green" : "bg-signal-red"}`} />
                      {c.is_active ? "Active" : "Inactive"}
                    </span>
                  </td>
                  <td className="font-mono text-xs">{c.edge_node_id}</td>
                  <td className="text-right font-mono">{c.fps}</td>
                  <td className="max-w-[320px] truncate font-mono text-xs text-mist">{c.stream_url}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty title="No cameras registered">Cameras added to this venue will be listed here with their status and stream settings.</Empty>
      )}
    </Section>
  );
}
