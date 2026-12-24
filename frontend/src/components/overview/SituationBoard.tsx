import Link from "next/link";
import type { TwinZoneCard } from "@/services/api";
import { PulseLine } from "./PulseLine";

/** One line that answers the first question: is anywhere in trouble? */
export function SituationBoard({ zones, openAlerts, loading }: { zones: TwinZoneCard[]; openAlerts: number; loading: boolean }) {
  const worst = [...zones].sort((a, b) => b.risk.dcrs - a.risk.dcrs)[0];
  const noData = !worst || zones.every((z) => z.risk.band === "unmonitored");
  const band = noData ? "unmonitored" : worst.risk.band || "green";
  const hot = band === "orange" || band === "red";

  const headline = noData
    ? loading
      ? "Reading the venue…"
      : "No live crowd data yet"
    : hot
      ? `${worst.zone.name} needs action now`
      : band === "yellow"
        ? `Keep an eye on ${worst.zone.name}`
        : "All zones are at low risk";

  const href = openAlerts ? "/risk" : noData ? "/upload" : "/twin";

  return (
    <section className="hero" data-band={band} aria-live="polite">
      <PulseLine risk={noData ? 0 : worst.risk.dcrs} />
      <div className="relative flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h2>{headline}</h2>
          <p>
            {noData
              ? "Upload a clip to start scoring the venue."
              : `Highest score is ${worst.risk.dcrs.toFixed(0)} in zone ${worst.zone.code}. ${
                  openAlerts ? `${openAlerts} alert${openAlerts > 1 ? "s" : ""} waiting for a decision.` : "No alerts waiting."
                }`}
          </p>
        </div>
        <Link href={href} className="hero-btn">
          {openAlerts ? "Review decisions" : noData ? "Upload a clip" : "Open digital twin"}
        </Link>
      </div>
    </section>
  );
}
