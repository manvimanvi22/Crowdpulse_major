"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  ComposedChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  ReferenceArea,
  ReferenceDot,
  ReferenceLine,
} from "recharts";
import { fetchTrends, TrendResponse } from "@/services/api";
import { BAND_NAME, BandBadge, Empty, Kpi, Section, bandOfScore } from "@/components/console/ui";
import { TrendSkeleton } from "./Skeletons";

const BANDS = [
  { y1: 80, y2: 100, fill: "rgba(208,49,63,0.16)" },
  { y1: 60, y2: 80, fill: "rgba(217,105,31,0.16)" },
  { y1: 40, y2: 60, fill: "rgba(199,154,26,0.17)" },
  { y1: 0, y2: 40, fill: "rgba(18,119,133,0.10)" },
];

function fmtTime(t: number) {
  const s = Math.round(t);
  return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : `${s}s`;
}

type Row = { t: number; risk: number | null; people: number | null; dark: boolean };

function ChartTip({ active, payload }: { active?: boolean; payload?: { payload: Row }[] }) {
  if (!active || !payload?.length) return null;
  const r = payload[0].payload;
  return (
    <div className="rounded-lg border border-line bg-panel px-3 py-2 text-xs shadow-sm">
      <div className="font-semibold text-ink">{fmtTime(r.t)} into the clip</div>
      {r.dark ? (
        <div className="mt-1 text-mist">Too dark to count, left out</div>
      ) : (
        <>
          <div className="mt-1 text-ink">
            Risk score {r.risk != null ? Math.round(r.risk) : "–"}
            {r.risk != null && <span className="text-mist"> · {BAND_NAME[bandOfScore(r.risk)]}</span>}
          </div>
          <div className="text-ink">{r.people ?? "–"} people counted</div>
        </>
      )}
    </div>
  );
}

/** Risk score and people counted across one analysed clip, from the same formula as the rest of the app. */
export function TrendChart() {
  const [data, setData] = useState<TrendResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [zone, setZone] = useState<string>("");
  const [runId, setRunId] = useState<string>("");

  useEffect(() => {
    let alive = true;
    const load = () =>
      fetchTrends(zone || undefined, runId || undefined)
        .then((d) => {
          if (!alive) return;
          setData(d);
          setError(null);
        })
        .catch(() => alive && setError("The trend is unavailable. Check that the backend is running."));
    load();
    const id = window.setInterval(load, runId === "live" ? 5000 : 15000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [zone, runId]);

  const points = data?.points || [];
  const step = data?.step_seconds || 1;
  const rows: Row[] = useMemo(
    () => points.map((p) => ({ t: p.t, risk: p.dark ? null : p.dcrs, people: p.dark ? null : p.count, dark: p.dark })),
    [points],
  );
  const dark = useMemo(() => rows.filter((r) => r.dark), [rows]);
  const sum = data?.summary;
  const live = data?.source === "live";
  const peakBand = sum?.peak_dcrs != null ? bandOfScore(sum.peak_dcrs) : "green";
  const reported = data?.reported?.dcrs;
  const maxPeople = Math.max(10, ...rows.map((r) => r.people ?? 0));

  const selects = data && data.source !== "none" && (
    <div className="flex flex-wrap items-center gap-2 text-xs text-mist">
      <label className="flex items-center gap-1.5">
        Zone
        <select
          className="field !h-8 !w-auto !py-0 !text-xs"
          value={data.zone_code || ""}
          onChange={(e) => setZone(e.target.value)}
        >
          {data.zones.map((z) => (
            <option key={z.code} value={z.code}>
              {z.code} · {z.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-1.5">
        Source
        <select
          className="field !h-8 !w-auto !max-w-[11rem] !py-0 !text-xs"
          value={data.run_id || ""}
          onChange={(e) => setRunId(e.target.value)}
        >
          {data.runs.map((r) => (
            <option key={r.id} value={r.id}>
              {r.live ? r.name : r.name}
            </option>
          ))}
        </select>
      </label>
    </div>
  );

  if (!data && !error) return <TrendSkeleton />;

  if (!data || data.source === "none") {
    return (
      <Section title="Risk and people over time" hint="From your analysed clips">
        {error ? (
          <p className="notice notice-warn">{error}</p>
        ) : (
          <Empty
            title="No analysed clip yet"
            action={
              data ? (
                <span className="flex flex-wrap justify-center gap-2">
                  <Link href="/upload" className="btn-primary">
                    Analyse a clip
                  </Link>
                  <Link href="/cameras" className="btn-outline">
                    Connect a camera
                  </Link>
                </span>
              ) : undefined
            }
          >
            Analyse a clip or connect a camera and its risk trend will appear here.
          </Empty>
        )}
      </Section>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label={`Most in zone ${data.zone_code} at once`} value={sum?.peak_count != null ? sum.peak_count.toLocaleString() : "–"} sub="this zone's busiest frame" icon="users" tint={1} />
        <Kpi
          label="Peak risk"
          value={
            <span className="inline-flex items-center gap-2">
              {sum?.peak_dcrs != null ? Math.round(sum.peak_dcrs) : "–"}
              {sum?.peak_dcrs != null && <BandBadge band={peakBand}>{BAND_NAME[peakBand]}</BandBadge>}
            </span>
          }
          sub={sum?.peak_t != null ? `at ${fmtTime(sum.peak_t)}` : undefined}
          tone={sum?.peak_dcrs != null ? peakBand : undefined}
          tint={2}
        />
        <Kpi
          label="Time at High or above"
          value={sum ? `${Math.round(sum.hot_seconds)} s` : "–"}
          sub={sum ? `${Math.round(sum.hot_share * 100)}% of the counted time` : undefined}
          tint={3}
        />
        <Kpi
          label="Frames too dark"
          value={sum ? `${sum.dark_frames} of ${sum.frames}` : "–"}
          sub={sum && sum.dark_frames > 0 ? "left out, not counted as empty" : "none left out"}
          tint={4}
        />
      </div>

      <Section
        title="Risk and people over time"
        hint={`${data.zone_code} · ${data.zone_name} · ${data.clip_name}${live ? " · updates as the camera runs" : ""}`}
        action={selects}
      >
        <div className="h-[260px] sm:h-[310px]">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={rows} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
              {BANDS.map((b) => (
                <ReferenceArea key={b.y1} yAxisId="r" y1={b.y1} y2={b.y2} fill={b.fill} ifOverflow="hidden" />
              ))}
              {dark.map((d) => (
                <ReferenceArea key={d.t} yAxisId="r" x1={d.t - step / 2} x2={d.t + step / 2} fill="rgba(122,138,140,0.30)" ifOverflow="hidden" />
              ))}
              <CartesianGrid stroke="rgb(var(--c-line))" vertical={false} />
              <XAxis dataKey="t" type="number" domain={["dataMin", "dataMax"]} tickFormatter={fmtTime} stroke="rgb(var(--c-mist))" fontSize={12} tickLine={false} minTickGap={28} />
              <YAxis yAxisId="r" domain={[0, 100]} ticks={[0, 40, 60, 80, 100]} stroke="rgb(var(--c-mist))" fontSize={12} tickLine={false} axisLine={false} width={34} />
              <YAxis yAxisId="p" orientation="right" domain={[0, Math.ceil(maxPeople * 1.1)]} stroke="rgb(var(--c-mist))" fontSize={12} tickLine={false} axisLine={false} width={44} allowDecimals={false} />
              <Tooltip content={<ChartTip />} />
              {reported != null && (
                <ReferenceLine
                  yAxisId="r"
                  y={reported}
                  stroke="rgb(var(--c-ink))"
                  strokeDasharray="4 4"
                  strokeOpacity={0.55}
                  label={{ value: `${live ? "Latest score" : "Report score"} ${Math.round(reported)}`, position: "insideBottomRight", fontSize: 11, fill: "rgb(var(--c-ink))" }}
                />
              )}
              <Line yAxisId="p" type="monotone" dataKey="people" name="People counted" stroke="#35bfd0" strokeWidth={2} dot={rows.length <= 3} connectNulls={false} isAnimationActive={false} />
              <Line yAxisId="r" type="monotone" dataKey="risk" name="Risk score" stroke="rgb(var(--c-ink))" strokeWidth={2.75} dot={rows.length <= 3} connectNulls={false} isAnimationActive={false} />
              {sum?.peak_t != null && sum.peak_dcrs != null && (
                <ReferenceDot yAxisId="r" x={sum.peak_t} y={sum.peak_dcrs} r={5} fill="#d9691f" stroke="#fff" strokeWidth={2} ifOverflow="visible" />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        <ul className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-mist">
          <li className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded bg-ink" />Risk score (left)</li>
          <li className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded bg-[#35bfd0]" />People counted (right)</li>
          <li className="flex items-center gap-1.5"><span className="h-0.5 w-4 border-t-2 border-dashed border-ink/60" />{live ? "Latest score" : "Score shown in reports"}</li>
          {dark.length > 0 && <li className="flex items-center gap-1.5"><span className="h-3 w-4 rounded-sm bg-mist/30" />Too dark to count</li>}
        </ul>
        {reported != null && sum?.peak_dcrs != null && !live && Math.abs(sum.peak_dcrs - reported) >= 3 && (
          <p className="mt-2 text-xs text-mist">
            The report shows one score for the whole clip. The line above is the score for each moment, so its peak can be higher.
          </p>
        )}
        <p className="mt-2 text-xs text-mist">
          People counts on this page are for the selected zone only. The Overview page adds up all zones at the busiest moment of the whole view, so its numbers can differ.
        </p>
        {error && <p className="notice notice-warn mt-3">{error}</p>}
      </Section>
    </div>
  );
}
