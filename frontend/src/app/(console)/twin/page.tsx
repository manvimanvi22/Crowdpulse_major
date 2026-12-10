"use client";

import clsx from "clsx";
import { useEffect, useState } from "react";
import { useConsole } from "@/components/console/ConsoleProvider";
import { Empty, Section } from "@/components/console/ui";
import { ZoneDetailPanel } from "@/components/console/ZoneDetailPanel";
import { DigitalTwinMap } from "@/components/digital-twin/DigitalTwinMap";

export default function TwinPage() {
  const { snap, loading, peakZone, mapFlash, lastSync } = useConsole();
  const zones = snap?.zones || [];
  const [sel, setSel] = useState<string | null>(null);

  useEffect(() => {
    if (!sel && peakZone) setSel(peakZone);
  }, [peakZone, sel]);

  const selected = zones.find((z) => z.zone.code === sel) || null;

  return (
    <div className="grid items-start gap-5 xl:grid-cols-12">
      <Section
        title="Venue map"
        hint={lastSync ? `Updated ${new Date(lastSync).toLocaleTimeString()}` : "Connecting…"}
        className={clsx("xl:col-span-8", mapFlash && "map-flash-ring")}
      >
        {loading && !snap ? (
          <div className="flex h-80 items-center justify-center text-sm text-mist">Loading map…</div>
        ) : zones.length ? (
          <DigitalTwinMap zones={zones} peakZoneCode={peakZone} heightClass="max-h-[62vh]" selectedCode={sel} onSelect={setSel} />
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
                aria-pressed={sel === z.zone.code}
                className={clsx("btn-ghost btn-sm", sel === z.zone.code && "!border-accent !text-accent")}
              >
                Zone {z.zone.code}
              </button>
            ))}
          </div>
        )}
      </Section>

      <div className="min-w-0 xl:col-span-4">
        <ZoneDetailPanel zone={selected} />
      </div>
    </div>
  );
}
