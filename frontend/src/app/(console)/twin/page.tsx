"use client";

import { useEffect, useState } from "react";
import { useConsole } from "@/components/console/ConsoleProvider";
import { Empty, Section } from "@/components/console/ui";
import { ZoneDetailPanel } from "@/components/console/ZoneDetailPanel";
import { DigitalTwinMap } from "@/components/digital-twin/DigitalTwinMap";

const LEGEND = [
  ["bg-signal-green", "Low · < 40"],
  ["bg-signal-yellow", "Elevated · 40–59"],
  ["bg-signal-orange", "High · 60–79"],
  ["bg-signal-red", "Critical · ≥ 80"],
];

export default function TwinPage() {
  const { snap, loading, peakZone, mapFlash, lastSync } = useConsole();
  const zones = snap?.zones || [];
  const [sel, setSel] = useState<string | null>(null);

  useEffect(() => {
    if (!sel && peakZone) setSel(peakZone);
  }, [peakZone, sel]);

  const selected = zones.find((z) => z.zone.code === sel) || null;

  return (
    <div className="grid gap-6 xl:grid-cols-12">
      <Section
        title="Venue twin"
        hint={lastSync ? `Updated ${new Date(lastSync).toLocaleTimeString()}` : "Connecting…"}
        className={`xl:col-span-8 ${mapFlash ? "map-flash-ring" : ""}`}
        action={
          <ul className="hidden flex-wrap items-center gap-x-4 gap-y-1 sm:flex">
            {LEGEND.map(([c, l]) => (
              <li key={l} className="flex items-center gap-1.5 text-[11px] text-mist">
                <span className={`h-2 w-2 rounded-full ${c}`} />
                {l}
              </li>
            ))}
          </ul>
        }
      >
        {loading && !snap ? (
          <div className="flex h-[480px] items-center justify-center text-sm text-mist">Loading twin…</div>
        ) : zones.length ? (
          <DigitalTwinMap zones={zones} peakZoneCode={peakZone} heightClass="h-[min(58vh,520px)]" selectedCode={sel} onSelect={setSel} showLegend={false} />
        ) : (
          <Empty title="No zones available">The venue has no zone data yet.</Empty>
        )}
        {zones.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-2">
            {zones.map((z) => (
              <button
                key={z.zone.id}
                type="button"
                onClick={() => setSel(z.zone.code)}
                className={`chip ${sel === z.zone.code ? "!border-accent !text-accent" : ""}`}
              >
                {z.zone.code}
              </button>
            ))}
          </div>
        )}
      </Section>

      <section className="xl:col-span-4">
        <ZoneDetailPanel zone={selected} />
      </section>
    </div>
  );
}
