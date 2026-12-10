"use client";

import Link from "next/link";
import clsx from "clsx";
import { useEffect, useState } from "react";
import { useConsole } from "@/components/console/ConsoleProvider";
import { bandOfScore, Kpi, Section } from "@/components/console/ui";
import { DigitalTwinMap } from "@/components/digital-twin/DigitalTwinMap";
import { DetectionProofPlayer } from "@/components/cameras/DetectionProofPlayer";
import { DecisionQueue } from "@/components/risk/DecisionQueue";
import { Donut } from "@/components/overview/Donut";
import { PipelineSteps, Step } from "@/components/overview/PipelineSteps";
import { RecentActivity } from "@/components/overview/RecentActivity";
import { SituationBoard } from "@/components/overview/SituationBoard";
import { ZoneTable } from "@/components/overview/ZoneTable";

// Neutral series colours: risk colours stay reserved for risk.
const ZONE_COLORS = ["rgb(var(--c-accent))", "rgb(var(--c-series2))", "rgb(var(--c-series3))", "rgb(var(--c-series4))"];

export default function OverviewPage() {
  const { user, snap, venue, loading, proof, peakZone, maxRisk, peopleInView, openAlerts, mapFlash, onAlertAcked } =
    useConsole();
  const zones = snap?.zones || [];
  const alerts = snap?.alerts || [];
  const [sel, setSel] = useState<string | null>(null);

  useEffect(() => {
    if (!sel && peakZone) setSel(peakZone);
  }, [peakZone, sel]);

  const cams = venue?.cameras || [];
  const waiting = loading && !snap;
  const noData = zones.every((z) => z.risk.band === "unmonitored");

  const now = new Date();
  const greeting = now.getHours() < 12 ? "Good morning" : now.getHours() < 17 ? "Good afternoon" : "Good evening";

  const steps: Step[] = [
    { title: "Footage", note: proof ? "Clip received" : "Waiting for a clip", state: proof ? "done" : "current" },
    { title: "Detection", note: proof ? "People counted" : "Not started", state: proof ? "done" : "waiting" },
    { title: "Risk scoring", note: noData ? "No live scores" : "Zones scored", state: noData ? "waiting" : "done" },
    {
      title: "Decision",
      note: openAlerts ? `${openAlerts} waiting for you` : noData ? "Not started" : "Nothing pending",
      state: openAlerts ? "current" : noData ? "waiting" : "done",
    },
  ];

  const peopleSlices = [...zones]
    .sort((a, b) => a.zone.code.localeCompare(b.zone.code))
    .map((z, i) => ({ label: z.zone.name, value: z.metrics.count || 0, color: ZONE_COLORS[i % ZONE_COLORS.length] }));

  const actions = alerts.flatMap((a) => a.actions || []);
  const countOf = (s: string) => actions.filter((x) => (x.status || "pending").toLowerCase() === s).length;
  const actionSlices = [
    { label: "Waiting", value: countOf("pending"), color: "rgb(var(--c-series2))" },
    { label: "Accepted", value: countOf("accepted") + countOf("executed"), color: "rgb(var(--c-accent))" },
    { label: "Dismissed", value: countOf("dismissed"), color: "rgb(var(--c-series4))" },
  ];

  return (
    <div className="space-y-4 md:space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-semibold leading-tight text-ink sm:text-3xl">
            {greeting}, {user.full_name}
          </h2>
          <p className="mt-0.5 text-sm text-mist">{venue ? [venue.name, venue.location].filter(Boolean).join(", ") : "Loading venue…"} at a glance.</p>
        </div>
        <span className="chip">{now.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</span>
      </div>

      <SituationBoard zones={zones} openAlerts={openAlerts} loading={loading} />

      <div className="grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4">
        <Kpi tint={1} icon="users" label="People in view" value={waiting ? "—" : peopleInView.toLocaleString()} sub="across all zones" />
        <Kpi tint={2} ring={{ percent: noData ? 0 : maxRisk, band: bandOfScore(maxRisk) }} label="Peak risk score" value={waiting || noData ? "—" : maxRisk.toFixed(1)} sub={noData ? "no data yet" : `zone ${peakZone}`} />
        <Kpi tint={3} icon="bell" label="Open alerts" value={openAlerts} sub="need a decision" />
        <Kpi tint={4} icon="camera" label="Cameras active" value={`${cams.filter((c) => c.is_active).length} / ${cams.length}`} sub={`${venue?.zones.length ?? 0} zones monitored`} />
      </div>

      <Section title="Analysis progress" hint="From camera footage to your decision">
        <PipelineSteps steps={steps} />
      </Section>

      <div className="grid gap-4 md:gap-5 xl:grid-cols-12">
        <Section title="Zone summary" hint="Select a zone to find it on the map" className="xl:col-span-8" flush action={<Link href="/twin" className="btn-ghost btn-sm">Zone details</Link>}>
          <ZoneTable zones={zones} selected={sel} onSelect={setSel} />
        </Section>
        <Section title="Where people are" hint="Share of the crowd by zone" className="xl:col-span-4">
          <Donut slices={peopleSlices} total={peopleInView.toLocaleString()} caption="people" />
        </Section>
      </div>

      <div className="grid gap-4 md:gap-5 xl:grid-cols-12">
        <Section title="Venue map" hint="Live risk by zone" className={clsx("xl:col-span-7", mapFlash && "map-flash-ring")}>
          <DigitalTwinMap zones={zones} peakZoneCode={peakZone} selectedCode={sel} onSelect={setSel} />
        </Section>
        <div className="min-w-0 xl:col-span-5">
          <DetectionProofPlayer {...(proof || {})} />
        </div>
      </div>

      <div className="grid gap-4 md:gap-5 xl:grid-cols-12">
        <div className="min-w-0 xl:col-span-5">
          <DecisionQueue alerts={alerts} onAcked={onAlertAcked} limit={2} />
        </div>
        <div className="flex min-w-0 flex-col gap-4 md:gap-5 xl:col-span-7">
          <Section title="Action status" hint="Recommended actions on current alerts">
            <Donut slices={actionSlices} total={actions.length} caption="actions" legendValue={(s) => s.value} />
          </Section>
          <Section title="Recent activity" hint="Latest uploads and decisions" className="flex-1" flush>
            <RecentActivity alerts={alerts} />
          </Section>
        </div>
      </div>
    </div>
  );
}
