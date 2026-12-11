"use client";

import { useMemo, useState } from "react";
import { ApiError, runWhatIf, WhatIfResult } from "@/services/api";
import { BAND_BG, BandBadge, Empty, Section } from "@/components/console/ui";

const EXIT_OPTIONS = ["", "Gate-A", "Gate-B", "Gate-C", "Gate-D", "Gate-E"];
const ZONE_OPTIONS = ["", "A", "B", "C", "D"];
const HORIZONS = [5, 10];
const NO_EXIT = "No adjacent exit with data";

type Props = {
  exits?: string[];
  zoneCodes?: string[];
};

export function WhatIfPanel({ exits, zoneCodes }: Props) {
  const exitChoices = useMemo(() => {
    const fromVenue = (exits || []).filter(Boolean);
    if (fromVenue.length) return ["", ...Array.from(new Set(fromVenue))];
    return EXIT_OPTIONS;
  }, [exits]);

  const zoneChoices = useMemo(() => {
    const fromVenue = (zoneCodes || []).filter(Boolean);
    if (fromVenue.length) return ["", ...fromVenue];
    return ZONE_OPTIONS;
  }, [zoneCodes]);

  const [closeExit, setCloseExit] = useState("Gate-C");
  const [rain, setRain] = useState(0);
  const [vip, setVip] = useState("");
  const [holdIngress, setHoldIngress] = useState(false);
  const [horizon, setHorizon] = useState(10);
  const [result, setResult] = useState<WhatIfResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onRun = async (preset?: "gate-c" | "rain" | "vip") => {
    let nextExit = closeExit;
    let nextRain = rain;
    let nextVip = vip;
    let nextHold = holdIngress;

    if (preset === "gate-c") {
      nextExit = "Gate-C";
      nextRain = 0;
      nextVip = "";
      nextHold = false;
      setCloseExit("Gate-C");
      setRain(0);
      setVip("");
      setHoldIngress(false);
    } else if (preset === "rain") {
      nextExit = "";
      nextRain = 20;
      nextVip = "";
      setCloseExit("");
      setRain(20);
      setVip("");
    } else if (preset === "vip") {
      nextExit = "";
      nextRain = 0;
      nextVip = "B";
      setCloseExit("");
      setRain(0);
      setVip("B");
    }

    setLoading(true);
    setError(null);
    try {
      const data = await runWhatIf({
        name:
          preset === "gate-c"
            ? "Close Gate-C"
            : preset === "rain"
              ? "Heavy rainfall"
              : preset === "vip"
                ? "VIP ingress Zone B"
                : "Ops what-if",
        close_exits: nextExit ? [nextExit] : [],
        rainfall_mm_h: nextRain,
        vip_zone: nextVip || null,
        hold_ingress: nextHold,
        horizon_minutes: horizon,
      });
      setResult(data);
    } catch (e) {
      setResult(null);
      setError(e instanceof ApiError ? e.message : "Simulation API unavailable");
    } finally {
      setLoading(false);
    }
  };

  const delta = result?.dcrs_delta;
  const rising = typeof delta === "number" && delta > 0.05;

  return (
    <div className="grid items-start gap-5 xl:grid-cols-12">
      <Section title="Scenario" hint="Change conditions, then compare with the live venue" className="xl:col-span-5">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <span className="mr-1 text-xs text-mist">Presets</span>
          <button type="button" onClick={() => onRun("gate-c")} disabled={loading} className="btn-ghost btn-sm">Close Gate-C</button>
          <button type="button" onClick={() => onRun("rain")} disabled={loading} className="btn-ghost btn-sm">Rain 20 mm/h</button>
          <button type="button" onClick={() => onRun("vip")} disabled={loading} className="btn-ghost btn-sm">VIP in zone B</button>
        </div>

        <div className="space-y-4">
          <label className="block">
            <span className="field-label">Close an exit</span>
            <select className="field" value={closeExit} onChange={(e) => setCloseExit(e.target.value)}>
              {exitChoices.map((e) => (
                <option key={e || "none"} value={e}>
                  {e || "None, keep all exits open"}
                </option>
              ))}
            </select>
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="field-label">Rainfall (mm/h)</span>
              <input type="number" min={0} max={80} className="field" value={rain} onChange={(e) => setRain(Number(e.target.value))} />
            </label>
            <label className="block">
              <span className="field-label">Look ahead</span>
              <select className="field" value={horizon} onChange={(e) => setHorizon(Number(e.target.value))}>
                {HORIZONS.map((h) => (
                  <option key={h} value={h}>
                    {h} minutes
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block">
            <span className="field-label">VIP movement</span>
            <select className="field" value={vip} onChange={(e) => setVip(e.target.value)}>
              {zoneChoices.map((z) => (
                <option key={z || "none"} value={z}>
                  {z ? `Zone ${z}` : "None"}
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-2.5 text-sm text-ink">
            <input type="checkbox" checked={holdIngress} onChange={(e) => setHoldIngress(e.target.checked)} className="h-4 w-4 accent-[rgb(var(--c-accent))]" />
            Hold new entries at entry zones
          </label>

          <button type="button" onClick={() => onRun()} disabled={loading} className="btn-primary w-full">
            {loading ? "Simulating…" : `Predict next ${horizon} minutes`}
          </button>
        </div>
        {error && <p className="notice notice-error mt-4" role="alert">{error}</p>}
      </Section>

      <Section title="Forecast" hint={result ? "Compared with the same period if nothing changes" : undefined} className="xl:col-span-7">
        {!result ? (
          <Empty title={loading ? "Simulating…" : "No forecast yet"}>
            Choose a preset or set your own conditions to see how risk would change.
          </Empty>
        ) : (
          <div className="space-y-5">
            <div className="grid grid-cols-3 gap-2 sm:gap-3">
              <div className="rounded-lg border border-line bg-soft/60 p-3">
                <div className="text-xs text-mist">If nothing changes</div>
                <div className="font-display text-3xl font-semibold text-ink">{(result.baseline_peak_dcrs ?? 0).toFixed(1)}</div>
              </div>
              <div className="rounded-lg border border-line bg-soft/60 p-3">
                <div className="text-xs text-mist">With your scenario</div>
                <div className="font-display text-3xl font-semibold text-ink">{result.predicted_peak_dcrs?.toFixed(1)}</div>
              </div>
              <div className="rounded-lg border border-line bg-soft/60 p-3">
                <div className="text-xs text-mist">Change</div>
                <div className={`font-display text-3xl font-semibold ${rising ? "text-signal-orange" : "text-signal-green"}`}>
                  {typeof delta === "number" ? `${delta > 0 ? "+" : ""}${delta.toFixed(1)}` : "—"}
                </div>
              </div>
            </div>

            <p className="text-sm leading-relaxed text-ink">{result.narrative}</p>
            <p className="text-sm text-mist">
              Congested zones: <span className="font-semibold text-ink">{(result.congested_zones || []).join(", ") || "none"}</span>
            </p>

            {(result.options || []).length > 0 && (
              <div>
                <h3 className="mb-1 text-sm font-semibold text-ink">What you can do</h3>
                <p className="mb-2 text-xs text-mist">Each action was run through the same model. Highest zone risk afterwards:</p>
                <ul className="divide-y divide-line rounded-lg border border-line">
                  {(result.options || []).map((o, i) => (
                    <li key={o.title} className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm text-ink">
                      <span>
                        {o.title}
                        {i === 0 && <span className="chip ml-2">Safest</span>}
                      </span>
                      <span className="flex shrink-0 items-center gap-2 text-xs text-mist">
                        zone {o.zone}
                        <BandBadge band={o.band as keyof typeof BAND_BG}>{o.peak.toFixed(0)}</BandBadge>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {(result.zone_risks || []).length > 0 && (
              <div>
                <h3 className="mb-2 text-sm font-semibold text-ink">Zone forecast (before → after)</h3>
                <div className="space-y-2">
                  {(result.zone_risks || []).slice(0, 4).map((z) => {
                    const band = z.band || "green";
                    return (
                      <div key={z.zone_code} className="flex items-center gap-3 text-sm">
                        <span className="w-14 text-ink">Zone {z.zone_code}</span>
                        <span className="h-2 flex-1 overflow-hidden rounded-full bg-line">
                          <span className={`block h-full rounded-full ${BAND_BG[band]}`} style={{ width: `${Math.min(100, z.dcrs)}%` }} />
                        </span>
                        <span className="w-8 text-right text-xs text-mist">{z.before?.toFixed(0)} →</span>
                        <BandBadge band={band}>{z.dcrs?.toFixed(0)}</BandBadge>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {(result.recommended_actions || []).length > 0 && (
              <div>
                <h3 className="mb-2 text-sm font-semibold text-ink">Recommended actions</h3>
                <ul className="divide-y divide-line rounded-lg border border-line">
                  {(result.recommended_actions || []).filter((a) => a.title !== NO_EXIT).slice(0, 5).map((a, i) => (
                    <li key={`${a.action_type}-${i}`} className="flex justify-between gap-3 px-3 py-2.5 text-sm text-ink">
                      <span>{a.title}</span>
                    </li>
                  ))}
                </ul>
                {(result.recommended_actions || []).some((a) => a.title === NO_EXIT) && (
                  <p className="mt-2 text-xs text-mist">Note: no nearby exit with data was found, so no exit is suggested.</p>
                )}
              </div>
            )}
          </div>
        )}
      </Section>
    </div>
  );
}
