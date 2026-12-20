"use client";

import { useEffect, useMemo, useRef, useState } from "react";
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
import styles from "./whatif.module.css";

const EXIT_OPTIONS = ["", "Gate-A", "Gate-B", "Gate-C", "Gate-D", "Gate-E"];
const ZONE_OPTIONS = ["", "A", "B", "C", "D"];
const HORIZON = 10;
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
  const [result, setResult] = useState<WhatIfResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [minute, setMinute] = useState(0);
  const [playing, setPlaying] = useState(false);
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

  const onRun = async (preset?: "gate-c" | "rain" | "vip") => {
    const useHorizon = HORIZON;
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
      setMinute(0);
      setPlaying(false);
    } catch (e) {
      setResult(null);
      setError(e instanceof ApiError ? e.message : "Simulation API unavailable");
    } finally {
      setLoading(false);
    }
  };

  const last = result?.timeline ? Math.max(0, ...Object.values(result.timeline).map((rows) => rows[rows.length - 1]?.minute ?? 0)) : HORIZON;
  const playRef = useRef(last);
  playRef.current = last;
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => {
      setMinute((m) => {
        if (m >= playRef.current) {
          setPlaying(false);
          return m;
        }
        return m + 1;
      });
    }, 800);
    return () => clearInterval(id);
  }, [playing]);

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

          <label className="block">
            <span className="field-label">Rainfall (mm/h)</span>
            <input type="number" min={0} max={80} className="field" value={rain} onChange={(e) => setRain(Number(e.target.value))} />
          </label>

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
            {loading ? "Simulating…" : `Predict next ${HORIZON} minutes`}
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
            <div>
              <div className="font-display text-xl font-semibold text-ink">{result.scenario?.name || "Scenario"}</div>
              <div className="mt-0.5 text-xs text-mist">
                {(() => {
                  const top = (result.zone_risks || [])[0];
                  if (!top) return `Highest score in ${HORIZON} minutes: ${result.predicted_peak_dcrs?.toFixed(0)}`;
                  const b = top.band || bandOf(top.dcrs);
                  if (b === "green") return `All zones stay Low. Highest score in ${HORIZON} minutes: ${top.dcrs.toFixed(0)} (Zone ${top.zone_code})`;
                  const was = bandOf(top.before ?? top.dcrs);
                  return `Zone ${top.zone_code} ${was === b ? "stays" : "reaches"} ${BAND_WORD[b]} (score ${top.dcrs.toFixed(0)}) in ${HORIZON} minutes`;
                })()}
                {typeof delta === "number" && Math.abs(delta) >= 0.5 && (
                  <>
                    {" "}(<span className={rising ? "font-semibold text-signal-orange" : "font-semibold text-signal-green"}>{delta > 0 ? "+" : ""}{delta.toFixed(0)}</span> compared with no change)
                  </>
                )}
              </div>
            </div>

            {result.timeline && Object.keys(result.timeline).length > 0 && (() => {
              const tl = result.timeline;
              const codes = Object.keys(tl).sort();
              const at = (c: string, m: number) => tl[c].find((p) => p.minute === m) || tl[c].reduce((best, p) => (Math.abs(p.minute - m) < Math.abs(best.minute - m) ? p : best), tl[c][0]);
              const zoneFor = (c: string) => (result.zone_risks || []).find((z) => z.zone_code === c);
              const top = [...codes].sort((x, y) => at(y, minute).score - at(x, minute).score)[0];
              const sel = selected && tl[selected] ? selected : top;
              const here = at(sel, minute);
              const start = at(sel, 0);
              const expl = (result.explanations || []).find((e) => e.zone_code === sel);
              const zr = zoneFor(sel);
              const warnings = codes.flatMap((c) => {
                const rows = tl[c];
                const nowB = rows[0].score;
                const find = (th: number) => rows.find((p) => p.score >= th)?.minute;
                if (nowB < 60) {
                  const m = find(60);
                  if (m !== undefined && m > 0) return [{ c, text: `Zone ${c} reaches High in about ${m} min`, v: "--c-orange" }];
                }
                if (nowB < 40) {
                  const m = find(40);
                  if (m !== undefined && m > 0) return [{ c, text: `Zone ${c} becomes Elevated in about ${m} min`, v: "--c-yellow" }];
                }
                return [];
              });
              const whyParts: string[] = [];
              if (expl) {
                whyParts.push(...expl.causes);
                if (expl.summary) whyParts.push(expl.summary);
              }
              const tp = zr?.trend_pct ?? 0;
              if (Math.abs(tp) >= 0.5) {
                whyParts.push(`Recent counts here are ${tp > 0 ? "rising" : "falling"} by about ${Math.abs(tp).toFixed(0)}% a minute, so the model expects ${tp > 0 ? "more" : "fewer"} people.`);
              }
              if (!whyParts.length) whyParts.push(here.band === "green" ? "Nothing is pushing this zone up. People leave about as fast as they arrive." : "The crowd and the exits together set this score.");
              const means = here.band === "green" ? "Normal movement. Nothing to act on." : here.band === "yellow" ? "The crowd is getting dense. Keep an eye on the gates." : here.band === "orange" ? "Moving around will be hard and queues will build at the gates." : "People may be unable to move or leave. This needs action now.";
              const change = here.people - start.people;
              const gate = (zr?.exits || zr?.exits_effective || []).join(", ");
              return (
                <div className="space-y-4">
                  <div className="flex items-center gap-3 rounded-2xl bg-soft px-3.5 py-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        if (!playing && minute >= last) setMinute(0);
                        setPlaying((p) => !p);
                      }}
                      aria-label={playing ? "Pause" : "Play the next 10 minutes"}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[rgb(var(--c-accent))] text-white"
                    >
                      {playing ? "❚❚" : "▶"}
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={last}
                      step={1}
                      value={minute}
                      onChange={(e) => {
                        setPlaying(false);
                        setMinute(Number(e.target.value));
                      }}
                      aria-label="Minutes from now"
                      className="min-w-0 flex-1 accent-[rgb(var(--c-accent))]"
                    />
                    <div className="w-24 text-right text-xs text-mist">
                      <span className="text-sm font-semibold text-ink">{minute === 0 ? "Now" : `+${minute} min`}</span>
                      <br />
                      of next {last} min
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {warnings.length ? (
                      warnings.map((w) => (
                        <span key={w.c} className="rounded-full border px-3 py-1 text-xs text-ink" style={{ borderColor: `rgb(var(${w.v}))`, background: `rgb(var(${w.v}) / 0.1)` }}>
                          {w.text}
                        </span>
                      ))
                    ) : (
                      <span className="rounded-full border border-line px-3 py-1 text-xs text-mist">No zone is expected to get worse</span>
                    )}
                  </div>

                  <div className={`${styles.map} ${codes.join("") === "ABCD" ? styles.mapAbcd : styles.mapAuto}`}>
                    {codes.map((c) => {
                      const p = at(c, minute);
                      const v = BAND_VAR[p.band] || "--c-green";
                      const isSel = c === sel;
                      const area = codes.join("") === "ABCD" ? styles[`area${c}` as keyof typeof styles] : "";
                      return (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setSelected(c)}
                          aria-pressed={isSel}
                          className={`${styles.zone} ${area} relative min-h-[96px] rounded-2xl border-2 p-3.5 text-left ${p.band === "orange" || p.band === "red" ? styles.pulse : ""}`}
                          style={{
                            borderColor: `rgb(var(${v}) / 0.7)`,
                            background: `rgb(var(${v}) / 0.1)`,
                            boxShadow: isSel ? `0 0 0 3px rgb(var(${v}) / 0.3)` : undefined,
                          }}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-1">
                            <span className="whitespace-nowrap text-sm font-semibold text-ink">Zone {c}</span>
                            <span className="whitespace-nowrap rounded-full bg-white/80 px-2 py-0.5 text-xs font-semibold" style={{ color: `rgb(var(${v}))` }}>
                              {BAND_WORD[p.band]} · {p.score.toFixed(0)}
                            </span>
                          </div>
                          <div className="mt-1 font-display text-3xl font-semibold text-ink">{p.people.toLocaleString()}</div>
                          <div className="text-xs text-mist">people · {p.density.toFixed(1)} per m²</div>
                        </button>
                      );
                    })}
                  </div>

                  <div className="rounded-2xl border border-line p-4">
                    <div className="text-xs text-mist">What will happen</div>
                    <p className="text-sm text-ink">
                      {minute === 0
                        ? `Right now Zone ${sel} holds about ${here.people.toLocaleString()} people, ${here.density.toFixed(1)} on every square metre.`
                        : `In ${minute} minute${minute === 1 ? "" : "s"} Zone ${sel} will hold about ${here.people.toLocaleString()} people (${change >= 0 ? "up" : "down"} ${Math.abs(change).toLocaleString()} from now), ${here.density.toFixed(1)} on every square metre. Risk: ${BAND_WORD[here.band]}, score ${here.score.toFixed(0)}.`}
                    </p>
                    <div className="mt-3 text-xs text-mist">Why</div>
                    <div className="space-y-1.5 text-sm text-ink">
                      {whyParts.map((t) => (
                        <p key={t}>{t}</p>
                      ))}
                      {gate && <p className="text-xs text-mist">Exits used by this zone: {gate}.</p>}
                    </div>
                    <div className="mt-3 text-xs text-mist">What it means</div>
                    <p className="text-sm text-ink">{means}</p>
                    {zr && typeof zr.low === "number" && typeof zr.high === "number" && zr.high - zr.low >= 2 && (
                      <p className="mt-3 border-t border-dashed border-line pt-2 text-xs text-mist">
                        At minute {HORIZON} the score is likely between {zr.low.toFixed(0)} and {zr.high.toFixed(0)}, because gate speed and walking pace are estimates.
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
                <p className="mt-2">
                  {CONF_TEXT[result.confidence || "low"]}. {result.confidence_reason}{" "}
                  {accuracy && accuracy.matched > 0
                    ? `Forecast check: ${accuracy.matched} comparisons, average error ${accuracy.mean_error} points.`
                    : "Forecast check: not enough comparisons with real readings yet."}
                </p>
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
