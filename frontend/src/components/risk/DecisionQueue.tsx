"use client";

import Link from "next/link";
import { useState } from "react";
import { BandBadge, bandOfScore, Empty, Section } from "@/components/console/ui";
import { Icon } from "@/components/console/icons";
import { ackAction, TwinAction, TwinAlert } from "@/services/api";

function narrativeOf(a: TwinAlert): string {
  const e = a.explanation;
  if (!e) return "";
  if (typeof e === "string") return e;
  return e.narrative || "";
}

function topLabels(a: TwinAlert): string[] {
  const e = a.explanation;
  if (!e || typeof e === "string") return [];
  if (e.top_labels?.length) return e.top_labels;
  return (e.contributions || []).slice(0, 3).map((c) => c.label || c.feature);
}

function statusOf(act: TwinAction): string {
  return (act.status || "pending").toLowerCase();
}

type Props = {
  alerts: TwinAlert[];
  onAcked?: (alert: TwinAlert) => void;
  limit?: number;
};

export function DecisionQueue({ alerts, onAcked, limit = 99 }: Props) {
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [local, setLocal] = useState<Record<string, TwinAlert>>({});

  const visible = alerts.map((a) => local[a.id] || a);

  const onAck = async (alert: TwinAlert, act: TwinAction, status: "accepted" | "dismissed") => {
    const key = `${alert.id}:${act.action_type}:${status}`;
    setBusyKey(key);
    setError(null);
    try {
      const res = await ackAction({
        alert_id: alert.id,
        action_type: act.action_type,
        status,
      });
      setLocal((prev) => ({ ...prev, [alert.id]: res.alert }));
      onAcked?.(res.alert);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update action status");
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <Section
      title="Decisions"
      hint="Accept or dismiss each recommended action"
      className="h-full"
      action={alerts.length > limit ? <Link href="/risk" className="btn-ghost btn-sm">All {alerts.length}</Link> : undefined}
    >
      {error && (
        <p className="notice notice-error mb-3" role="alert">
          {error}
        </p>
      )}
      <div className="space-y-3">
        {visible.slice(0, limit).map((a, i) => {
          const why = narrativeOf(a);
          const labels = topLabels(a);
          const band = a.band || bandOfScore(a.dcrs);
          const actions = (a.actions || []).slice(0, 5);
          return (
            <details key={a.id} className="group rounded-lg border border-line bg-soft/60" open={i === 0}>
              <summary className="flex cursor-pointer list-none items-center gap-3 p-3">
                <BandBadge band={band}>Zone {a.zone_code}</BandBadge>
                <span className="min-w-0 flex-1 text-sm font-semibold text-ink">
                  Score {a.dcrs?.toFixed(0)}
                  <span className="block truncate text-xs font-normal text-mist">{actions.length} suggested actions</span>
                </span>
                <Icon name="chevron" className="text-mist transition-transform group-open:rotate-180" />
              </summary>
              <div className="space-y-2 border-t border-line p-3">
                {labels.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {labels.map((lab) => (
                      <span key={lab} className="chip !whitespace-normal">
                        {lab}
                      </span>
                    ))}
                  </div>
                )}
                {actions.map((act) => {
                  const pct = Math.round((typeof act.confidence === "number" ? act.confidence : 0) * 100);
                  const st = statusOf(act);
                  const acceptKey = `${a.id}:${act.action_type}:accepted`;
                  const dismissKey = `${a.id}:${act.action_type}:dismissed`;
                  const busy = busyKey === acceptKey || busyKey === dismissKey;
                  return (
                    <div key={act.action_type + act.title} className="rounded-lg border border-line bg-panel p-3">
                      <div className="text-sm text-ink">{act.title}</div>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs text-mist">{pct}% confidence</span>
                        {st !== "pending" ? (
                          <span className={st === "accepted" ? "text-xs font-semibold text-signal-green" : "text-xs text-mist"}>
                            {st.charAt(0).toUpperCase() + st.slice(1)}
                            {act.acked_by_name || act.acked_by ? ` by ${act.acked_by_name || act.acked_by}` : ""}
                          </span>
                        ) : (
                          <span className="flex gap-2">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => onAck(a, act, "dismissed")}
                              className="btn-ghost btn-sm"
                            >
                              {busyKey === dismissKey ? "Saving…" : "Dismiss"}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => onAck(a, act, "accepted")}
                              className="btn-primary btn-sm"
                            >
                              {busyKey === acceptKey ? "Saving…" : "Accept"}
                            </button>
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
                {(why || a.rationale) && (
                  <p className="whitespace-pre-line pt-1 text-xs leading-relaxed text-mist">{why || a.rationale}</p>
                )}
              </div>
            </details>
          );
        })}
        {!visible.length && (
          <Empty title="Nothing to decide">Alerts appear here when a zone reaches high or critical risk.</Empty>
        )}
      </div>
    </Section>
  );
}
