"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ApiError,
  ForecastAccuracy,
  GateWidths,
  getForecastAccuracy,
  getGateWidths,
  runWhatIf,
  saveGateWidths,
  WhatIfResult,
} from "@/services/api";
import { BAND_BG, BandBadge, Empty, Section } from "@/components/console/ui";

const EXIT_OPTIONS = ["", "Gate-A", "Gate-B", "Gate-C", "Gate-D", "Gate-E"];
const ZONE_OPTIONS = ["", "A", "B", "C", "D"];
const HORIZONS = [5, 10, 30];
const CONF_TEXT: Record<string, string> = { low: "Low confidence", medium: "Medium confidence", high: "High confidence" };
const BAND_VAR: Record<string, string> = { green: "--c-green", yellow: "--c-yellow", orange: "--c-orange", red: "--c-red" };
const BAND_WORD: Record<string, string> = { green: "Low", yellow: "Elevated", orange: "High", red: "Critical" };
const bandOf = (v: number) => (v >= 80 ? "red" : v >= 60 ? "orange" : v >= 40 ? "yellow" : "green");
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
  const [view, setView] = useState<"now" | "after">("after");
  const [selected, setSelected] = useState<string | null>(null);
  const [gates, setGates] = useState<GateWidths | null>(null);
  const [widthDraft, setWidthDraft] = useState<Record<string, string>>({});
  const [widthMsg, setWidthMsg] = useState<string | null>(null);
  const [accuracy, setAccuracy] = useState<ForecastAccuracy | null>(null);

  useEffect(() => {
    getGateWidths()
      .then((g) => {
        setGates(g);
        setWidthDraft(Object.fromEntries(g.exits.map((e) => [e.name, e.width_m ? String(e.width_m) : ""])));
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    const load = () => getForecastAccuracy().then(setAccuracy).catch(() => undefined);
    load();
    const id = setInterval(load, 60_000);
    return () => clearInterval(id);
  }, []);

  const onSaveWidths = async () => {
    const widths: Record<string, number> = {};
    for (const [k, v] of Object.entries(widthDraft)) if (v.trim()) widths[k] = Number(v);
    try {
      await saveGateWidths(widths);
      setWidthMsg("Saved. Run the prediction again to use them.");
    } catch (e) {
      setWidthMsg(e instanceof ApiError ? e.message : "Could not save gate widths");
    }
  };

  const onRun = async (preset?: "gate-c" | "rain" | "vip", hOverride?: number) => {
    const useHorizon = hOverride ?? horizon;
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
          [
            nextExit ? `Close ${nextExit}` : "",
            nextRain > 0 ? `Rain ${nextRain} mm/h` : "",
            nextVip ? `VIP in zone ${nextVip}` : "",
            nextHold ? "Hold entries" : "",
          ]
            .filter(Boolean)
            .join(" + ") || "No change",
        close_exits: nextExit ? [nextExit] : [],
        rainfall_mm_h: nextRain,
        vip_zone: nextVip || null,
        hold_ingress: nextHold,
        horizon_minutes: useHorizon,
      });
      setResult(data);
      setView("after");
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

        {gates && gates.exits.length > 0 && (
          <details className="mt-5 rounded-xl border border-line p-3.5">
            <summary className="cursor-pointer text-sm font-semibold text-ink">Gate widths (makes the prediction more accurate)</summary>
            <p className="mt-2 text-xs text-mist">Enter each gate&apos;s real width in metres. Gates left empty are assumed to be {gates.default_width_m} m wide, which lowers confidence.</p>
            <div className="mt-3 grid grid-cols-2 gap-2.5">
              {gates.exits.map((g) => (
                <label key={g.name} className="block">
                  <span className="field-label">{g.name} (m)</span>
                  <input
                    type="number"
                    min={0.5}
                    max={40}
                    step={0.1}
                    className="field"
                    value={widthDraft[g.name] ?? ""}
                    placeholder={String(gates.default_width_m)}
                    onChange={(e) => setWidthDraft((d) => ({ ...d, [g.name]: e.target.value }))}
                  />
                </label>
              ))}
            </div>
            <button type="button" onClick={onSaveWidths} className="btn-ghost btn-sm mt-3">Save widths</button>
            {widthMsg && <p className="mt-2 text-xs text-mist">{widthMsg}</p>}
          </details>
        )}
      </Section>

      <Section title="Forecast" hint={result ? "Compared with the same period if nothing changes" : undefined} className="xl:col-span-7">
        {!result ? (
          <Empty title={loading ? "Simulating…" : "No forecast yet"}>
            Choose a preset or set your own conditions to see how risk would change.
          </Empty>
        ) : (
          <div className="space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="font-display text-xl font-semibold text-ink">{result.scenario?.name || "Scenario"}</div>
                <div className="mt-0.5 text-xs text-mist">
                  If nothing changes: {(result.baseline_peak_dcrs ?? 0).toFixed(1)} · With your scenario: {result.predicted_peak_dcrs?.toFixed(1)} ·{" "}
                  <span className={rising ? "font-semibold text-signal-orange" : "font-semibold text-signal-green"}>
                    {typeof delta === "number" ? `${delta > 0 ? "+" : ""}${delta.toFixed(1)}` : "—"}
                  </span>
                </div>
              </div>
              <div className="inline-flex rounded-full bg-soft p-1" role="group" aria-label="Look ahead">
                <button
                  type="button"
                  onClick={() => setView("now")}
                  className={`rounded-full px-3.5 py-1 text-xs font-semibold transition-colors ${view === "now" ? "bg-white text-ink shadow-sm ring-1 ring-line" : "text-mist hover:text-ink"}`}
                >
                  Now
                </button>
                {HORIZONS.map((h) => (
                  <button
                    key={h}
                    type="button"
                    disabled={loading}
                    onClick={() => {
                      setHorizon(h);
                      if ((result.scenario?.horizon_minutes ?? horizon) === h) setView("after");
                      else onRun(undefined, h);
                    }}
                    className={`rounded-full px-3.5 py-1 text-xs font-semibold transition-colors ${
                      view === "after" && (result.scenario?.horizon_minutes ?? horizon) === h ? "bg-white text-ink shadow-sm ring-1 ring-line" : "text-mist hover:text-ink"
                    }`}
                  >
                    {h} min
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span
                className={`rounded-full border px-2.5 py-1 font-semibold ${
                  result.confidence === "high" ? "border-signal-green/50 bg-signal-green/10 text-signal-green" : result.confidence === "medium" ? "border-signal-yellow/50 bg-signal-yellow/10 text-signal-yellow" : "border-signal-orange/50 bg-signal-orange/10 text-signal-orange"
                }`}
                title={result.confidence_reason}
              >
                {CONF_TEXT[result.confidence || "low"]}
              </span>
              <span className="text-mist">{result.confidence_reason}</span>
              <span className="text-mist">
                {accuracy && accuracy.matched > 0
                  ? `· Forecast check: ${accuracy.matched} comparisons, average error ${accuracy.mean_error} points`
                  : "· Forecast check: not enough comparisons with real readings yet"}
              </span>
            </div>

            <p className="text-sm leading-relaxed text-mist">{result.narrative}</p>

            {(result.zone_risks || []).length > 0 && (() => {
              const zones = [...(result.zone_risks || [])].sort((x, y) => x.zone_code.localeCompare(y.zone_code)).slice(0, 8);
              const top = [...zones].sort((x, y) => y.dcrs - x.dcrs)[0];
              const sel = zones.find((z) => z.zone_code === selected) || top;
              const closed = new Set(result.scenario?.close_exits || []);
              const expl = (result.explanations || []).find((e) => e.zone_code === sel.zone_code);
              const now = view === "now";
              const score = (z: (typeof zones)[number]) => (now ? (z.before ?? z.dcrs) : z.dcrs);
              const band = (z: (typeof zones)[number]) => (now ? bandOf(score(z)) : z.band || bandOf(z.dcrs));
              return (
                <div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {zones.map((z) => {
                      const b = band(z);
                      const v = BAND_VAR[b] || "--c-green";
                      const isSel = z.zone_code === sel.zone_code;
                      const lo = Math.max(0, Math.min(100, z.low ?? z.dcrs));
                      const hi = Math.max(lo, Math.min(100, z.high ?? z.dcrs));
                      return (
                        <button
                          key={z.zone_code}
                          type="button"
                          onClick={() => setSelected(z.zone_code)}
                          className="rounded-2xl border p-3.5 text-left transition-shadow"
                          style={{
                            borderColor: `rgb(var(${v}))`,
                            background: `rgb(var(${v}) / 0.07)`,
                            boxShadow: isSel ? `0 0 0 3px rgb(var(${v}) / 0.28)` : "none",
                          }}
                          aria-pressed={isSel}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-sm font-semibold text-ink">Zone {z.zone_code}</span>
                            <span className="text-xs font-semibold" style={{ color: `rgb(var(${v}))` }}>{BAND_WORD[b]}</span>
                          </div>
                          <div className="mt-1 flex items-baseline gap-2">
                            <span className="font-display text-4xl font-semibold text-ink">{score(z).toFixed(0)}</span>
                            {!now && <span className="text-xs text-mist">was {z.before?.toFixed(0)}</span>}
                          </div>
                          {!now && (
                            <div className="mt-2">
                              <div className="relative h-2 rounded-full bg-line">
                                <span
                                  className="absolute top-0 h-2 rounded-full"
                                  style={{ left: `${lo}%`, width: `${Math.max(3, hi - lo)}%`, background: `rgb(var(${v}))` }}
                                />
                              </div>
                              <div className="mt-1 text-[11px] text-mist">Likely {lo.toFixed(0)} to {hi.toFixed(0)}</div>
                            </div>
                          )}
                          <div className="mt-2.5 flex flex-wrap gap-1.5">
                            {(z.exits || z.exits_effective || []).map((g) => {
                              const isClosed = closed.has(g);
                              return (
                                <span
                                  key={g}
                                  className={`rounded-full border px-2 py-0.5 text-[11px] ${isClosed && !now ? "border-signal-red/60 bg-signal-red/10 text-signal-red line-through" : "border-line text-mist"}`}
                                >
                                  {isClosed && !now ? "✕ " : ""}{g}
                                </span>
                              );
                            })}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  <div className="mt-4 rounded-2xl border border-line p-4">
                    <div className="flex items-center justify-between gap-3">
                      <div className="text-sm font-semibold text-ink">Zone {sel.zone_code}</div>
                      <div className="text-sm text-mist">
                        {sel.before?.toFixed(0)} → <span className="font-semibold text-ink">{sel.dcrs.toFixed(0)}</span>
                      </div>
                    </div>
                    {now ? (
                      <p className="mt-2 text-sm text-mist">Current state from the cameras. Choose a time above to see the prediction.</p>
                    ) : expl ? (
                      <div>
                        {expl.causes.map((c) => (
                          <p key={c} className="mt-2 text-sm text-ink">{c}</p>
                        ))}
                        {expl.summary && <p className="mt-2 text-sm font-medium text-ink">{expl.summary}</p>}
                        {expl.drivers.length > 0 && (
                          <ul className="mt-3 space-y-1 border-t border-line pt-2 text-xs text-mist">
                            {expl.drivers.map((d) => (
                              <li key={d.feature}>
                                <span className="font-semibold text-ink">{d.label}</span> ({Math.round(d.share * 100)}%): {d.detail}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ) : (
                      <p className="mt-2 text-sm text-mist">No meaningful change in this zone.</p>
                    )}
                    {!now && typeof sel.low === "number" && typeof sel.high === "number" && sel.high - sel.low >= 10 && (
                      <p className="mt-3 text-xs text-mist">
                        The range is wide ({sel.low.toFixed(0)} to {sel.high.toFixed(0)}) because this result depends on the assumed gate and crowd numbers. Entering gate widths narrows it.
                      </p>
                    )}
                  </div>
                </div>
              );
            })()}

            {(result.options || []).length > 0 && (
              <div>
                <h3 className="mb-1 text-sm font-semibold text-ink">What you can do</h3>
                <p className="mb-2 text-xs text-mist">Each action was run through the same model. Highest zone risk afterwards:</p>
                <ul className="space-y-2">
                  {(result.options || []).map((o, i) => (
                    <li key={o.title} className="flex items-center justify-between gap-3 rounded-full border border-line px-4 py-2 text-sm text-ink">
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

            {(result.recommended_actions || []).length > 0 && (
              <div>
                <h3 className="mb-2 text-sm font-semibold text-ink">Recommended actions</h3>
                <div className="flex flex-wrap gap-2">
                  {(result.recommended_actions || []).filter((a) => a.title !== NO_EXIT).slice(0, 5).map((a, i) => (
                    <span key={`${a.action_type}-${i}`} className="rounded-full border border-line px-3.5 py-1.5 text-sm text-ink">{a.title}</span>
                  ))}
                </div>
                {(result.recommended_actions || []).some((a) => a.title === NO_EXIT) && (
                  <p className="mt-2 text-xs text-mist">Note: no nearby exit with data was found, so no exit is suggested.</p>
                )}
              </div>
            )}

            {(result.assumptions || []).length > 0 && (
              <details className="rounded-xl border border-line p-3.5 text-xs text-mist">
                <summary className="cursor-pointer text-sm font-semibold text-ink">How this was worked out</summary>
                <ul className="mt-2 list-disc space-y-1 pl-4">
                  {(result.assumptions || []).map((a) => (
                    <li key={a}>{a}</li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
      </Section>
    </div>
  );
}
