"use client";

import styles from "./ReportView.module.css";
import type { ReportFacts } from "@/services/api";

const BAND_COLOR: Record<string, string> = { green: "#1d9e75", yellow: "#ba7517", orange: "#d85a30", red: "#e24b4a" };
const BAND_WORD: Record<string, string> = { green: "Low", yellow: "Elevated", orange: "High", red: "Critical" };

function Chart({ chart }: { chart: NonNullable<ReportFacts["chart"]> }) {
  const W = 640;
  const H = 170;
  const L = 36;
  const R = 630;
  const T = 24;
  const B = 150;
  const pts = chart.points;
  const maxT = Math.max(1, ...pts.map((p) => p.t));
  const maxC = Math.max(10, Math.ceil(Math.max(...pts.map((p) => p.count)) * 1.2));
  const x = (t: number) => L + ((R - L) * t) / maxT;
  const y = (c: number) => B - ((B - T) * c) / maxC;
  const line = pts.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)} ${y(p.count).toFixed(1)}`).join(" ");
  const area = `${line} L${x(pts[pts.length - 1].t).toFixed(1)} ${B} L${x(pts[0].t).toFixed(1)} ${B} Z`;
  const bx = x(chart.busiest.t);
  const by = y(chart.busiest.count);
  const label = `Busiest: ${chart.busiest.count} at ${chart.busiest.time}`;
  const lw = 12 + label.length * 6;
  const rough = maxC / 3;
  const mag = Math.pow(10, Math.floor(Math.log10(rough)));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((v) => v >= rough) || rough;
  const ticks = [1, 2, 3].map((k) => k * step).filter((v) => v < maxC);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`People counted over time. ${label}.`}>
      {ticks.map((v) => (
        <g key={v}>
          <line x1={L} x2={R} y1={y(v)} y2={y(v)} stroke="#d5e8dc" />
          <text x={L - 6} y={y(v) + 4} textAnchor="end" fontSize="11" fill="#5f7174">{v}</text>
        </g>
      ))}
      <path d={area} fill="#35bfd0" fillOpacity="0.18" />
      <path d={line} fill="none" stroke="#127785" strokeWidth="2.2" strokeLinejoin="round" />
      <line x1={bx} x2={bx} y1={by + 6} y2={B} stroke="#127785" strokeDasharray="3 3" />
      <circle cx={bx} cy={by} r="5.5" fill="#127785" />
      <rect x={Math.min(Math.max(bx - lw / 2, L), R - lw)} y={2} width={lw} height="20" rx="10" fill="#fbfefc" stroke="#127785" />
      <text x={Math.min(Math.max(bx, L + lw / 2), R - lw / 2)} y={16} textAnchor="middle" fontSize="11" fill="#1e3a3e">{label}</text>
      <text x={L} y={166} fontSize="11" fill="#5f7174">0:00</text>
      <text x={R} y={166} textAnchor="end" fontSize="11" fill="#5f7174">{chart.length}</text>
    </svg>
  );
}

export function ReportView({ facts }: { facts: ReportFacts }) {
  const peak = facts.peak;
  const risk = peak.risk ?? 0;
  const color = BAND_COLOR[peak.band || "green"];
  const C = 2 * Math.PI * 35;
  return (
    <div className={styles.root}>
      <div className={styles.hero}>
        <div className={styles.eyebrow}>
          <span className={styles.dot} />
          After-action report · {facts.venue}
        </div>
        <div className={styles.headline} aria-label={facts.headline}>
          {facts.headline.split("").map((c, i) =>
            c === " " ? (
              <span key={i} className={`${styles.letter} ${styles.space}`} style={{ ["--i" as string]: i }}>&nbsp;</span>
            ) : (
              <span key={i} className={styles.letter} style={{ ["--i" as string]: i }} aria-hidden="true">{c}</span>
            ),
          )}
        </div>
        <p className={styles.sub}>{facts.summary}</p>

        {facts.totals.clips > 0 && peak.risk != null && (
          <div className={styles.stats}>
            <svg width="86" height="86" viewBox="0 0 86 86" role="img" aria-label={`Highest risk ${risk.toFixed(1)} out of 100`}>
              <circle cx="43" cy="43" r="35" fill="none" stroke="#fff" strokeOpacity="0.14" strokeWidth="8" />
              <circle
                cx="43"
                cy="43"
                r="35"
                fill="none"
                stroke={peak.band === "green" ? "#54d5c6" : color}
                strokeWidth="8"
                strokeLinecap="round"
                strokeDasharray={`${(Math.min(100, risk) / 100) * C} ${C}`}
                transform="rotate(-90 43 43)"
              />
              <text x="43" y="49" textAnchor="middle" fontSize="20" fontWeight="600" fill="#fff">{risk.toFixed(0)}</text>
            </svg>
            <div className={styles.chip}><b>{peak.zone ? `Zone ${peak.zone}` : "n/a"}</b><span>highest risk · {peak.band_word}</span></div>
            <div className={styles.chip}><b>{facts.totals.most_people}</b><span>most people at once</span></div>
            <div className={styles.chip}><b>{facts.totals.unique_people ?? "n/a"}</b><span>unique people</span></div>
            <div className={styles.chip}><b>{facts.totals.events}</b><span>alerts and decisions</span></div>
          </div>
        )}

        <svg className={styles.ecg} viewBox="0 0 700 40" preserveAspectRatio="none" aria-hidden="true">
          <path
            className={styles.ecgPath}
            d="M0 22H150c8 0 10-14 18-14s10 26 20 26 12-24 22-24 10 12 18 12H460c8 0 10-14 18-14s10 26 20 26 12-24 22-24 10 12 18 12H700"
            fill="none"
            stroke="#43c7d7"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>

      <div className={styles.body}>
        {facts.chart && (
          <div className={styles.card}>
            <div className={styles.cardTitle}><span>People over time · {facts.chart.clip}</span><span className={styles.tag}>Measured</span></div>
            <Chart chart={facts.chart} />
          </div>
        )}

        {facts.clips.length > 0 && (
          <div className={styles.card}>
            <div className={styles.cardTitle}><span>Clips analysed</span><span className={styles.tag}>Measured</span></div>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr><th>Clip</th><th>Zone</th><th>Length</th><th>Most people at once</th><th>Unique people</th><th>Highest risk</th></tr>
                </thead>
                <tbody>
                  {facts.clips.map((c) => (
                    <tr key={c.name}>
                      <td>{c.name}</td>
                      <td>{c.zones.join(", ") || "n/a"}</td>
                      <td>{c.duration_sec ? `${Math.round(c.duration_sec)} s` : "n/a"}</td>
                      <td>{c.max_count}{c.busiest_time ? ` at ${c.busiest_time}` : ""}</td>
                      <td>{c.unique_tracks ?? "n/a"}</td>
                      <td>{c.peak_risk != null && c.peak_band ? `${c.peak_risk.toFixed(1)}, ${BAND_WORD[c.peak_band]}` : "n/a"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className={styles.zones}>
          {facts.zones.map((z) => (
            <div key={z.zone} className={styles.card} style={{ borderColor: BAND_COLOR[z.band] }}>
              <div className={styles.cardTitle}><span>Zone {z.zone}</span><span className={styles.tag}>Measured</span></div>
              <div className={styles.score}>
                {z.dcrs.toFixed(1)}
                <span className={styles.band} style={{ color: BAND_COLOR[z.band] }}>{BAND_WORD[z.band]}</span>
              </div>
              <div className={styles.muted} style={{ marginTop: 8 }}>
                {z.density != null && <>{Number(z.density).toFixed(2)} people per m²<br /></>}
                {z.opposing_flow != null && <>Opposing flow {Number(z.opposing_flow).toFixed(2)}<br /></>}
                {z.mean_speed != null && <>Speed {Number(z.mean_speed).toFixed(2)} m/s</>}
              </div>
            </div>
          ))}
          {facts.zones_not_analysed.length > 0 && facts.totals.clips > 0 && (
            <div className={`${styles.card} ${styles.cardDashed}`}>
              <div className={styles.cardTitle}><span>Zone {facts.zones_not_analysed.join(", ")}</span></div>
              <div className={styles.muted}>Not analysed in this run, so no readings are shown.</div>
            </div>
          )}
          <div className={`${styles.card} ${styles.wide}`}>
            <div className={styles.cardTitle}><span>What happened</span><span className={styles.tag}>Measured</span></div>
            {facts.events.length ? (
              facts.events.map((e, i) => (
                <div key={i} className={styles.event}>
                  {e.time && <b>{e.time}</b>}
                  <span>{e.text}</span>
                </div>
              ))
            ) : (
              <div className={styles.text}>No alerts were raised and no decisions were recorded.</div>
            )}
            <div className={styles.muted} style={{ marginTop: 8 }}>
              {facts.hotspots.length
                ? `Hotspots: zone ${facts.hotspots.join(", ")} reached Elevated (40) or above.`
                : "No hotspots. A zone is a hotspot only at Elevated (40) or above."}
            </div>
          </div>
        </div>

        <div className={`${styles.card} ${styles.cardSoft}`}>
          <div className={styles.cardTitle}><span>Standard guidance</span><span className={styles.tagGuide}>Not from this run</span></div>
          <div className={styles.muted}>{facts.guidance.join(" ")}</div>
        </div>
      </div>
    </div>
  );
}
