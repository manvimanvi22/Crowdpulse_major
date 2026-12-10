"use client";

import { useEffect, useState } from "react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from "recharts";
import { fetchTrends, TrendResponse } from "@/services/api";
import { Section } from "@/components/console/ui";


export function TrendChart() {
  const [data, setData] = useState<TrendResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () => {
      fetchTrends()
        .then((d) => {
          if (!alive) return;
          setData(d);
          setError(null);
        })
        .catch(() => {
          if (!alive) return;
          setData(null);
          setError("Trends unavailable");
        });
    };
    load();
    const id = window.setInterval(load, 10000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, []);

  const points = data?.points || [];
  const zone = data?.zone_code || "—";
  const source = data?.source || "—";

  return (
    <Section
      title="Density and risk over time"
      hint={data ? `Zone ${zone}, from ${source.replace(/_/g, " ")}` : "Updates every 10 seconds"}
      action={
        <ul className="flex gap-4 text-xs text-mist">
          <li className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-accent" />Density (people/m²)</li>
          <li className="flex items-center gap-1.5"><span className="h-0.5 w-4 border-t-2 border-dashed border-ink" />Risk score</li>
        </ul>
      }
    >
      <div className="h-[240px] sm:h-[280px]">
        {points.length > 0 ? (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={points} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
              <CartesianGrid stroke="rgb(var(--c-line))" vertical={false} />
              <XAxis dataKey="t" stroke="rgb(var(--c-mist))" fontSize={13} tickLine={false} minTickGap={24} />
              <YAxis yAxisId="d" stroke="rgb(var(--c-mist))" fontSize={13} tickLine={false} axisLine={false} width={36} />
              <YAxis yAxisId="r" orientation="right" domain={[0, 100]} stroke="rgb(var(--c-mist))" fontSize={13} tickLine={false} axisLine={false} width={42} />
              <Tooltip
                contentStyle={{
                  background: "rgb(var(--c-panel))",
                  border: "1px solid rgb(var(--c-line))",
                  borderRadius: 8,
                  color: "rgb(var(--c-ink))",
                  fontSize: 14,
                }}
              />
              <Line yAxisId="d" type="monotone" dataKey="density" name="Density" stroke="rgb(var(--c-accent))" strokeWidth={2.5} dot={false} isAnimationActive={false} />
              <Line yAxisId="r" type="monotone" dataKey="dcrs" name="Risk score" stroke="rgb(var(--c-ink))" strokeDasharray="5 4" strokeWidth={2} dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        ) : (
          <div className="flex h-full items-center justify-center text-sm text-mist">{error || "Waiting for trend data…"}</div>
        )}
      </div>
    </Section>
  );
}
