import Link from "next/link";
import clsx from "clsx";
import type { TwinZoneCard } from "@/services/api";
import { BAND_BG, BAND_TEXT } from "@/components/console/ui";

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
    <section className="panel relative" aria-live="polite">
      <span className={clsx("absolute inset-y-0 left-0 w-1.5", BAND_BG[band] || "bg-line")} aria-hidden />
      <div className="flex flex-wrap items-center justify-between gap-3 py-3.5 pl-6 pr-4 sm:pr-5">
        <div className="min-w-0">
          <h2 className={clsx("font-display text-2xl font-semibold leading-tight", hot ? BAND_TEXT[band] : "text-ink")}>{headline}</h2>
          <p className="mt-0.5 text-sm text-mist">
            {noData
              ? "Upload a clip to start scoring the venue."
              : `Highest score is ${worst.risk.dcrs.toFixed(0)} in zone ${worst.zone.code}. ${
                  openAlerts ? `${openAlerts} alert${openAlerts > 1 ? "s" : ""} waiting for a decision.` : "No alerts waiting."
                }`}
          </p>
        </div>
        <Link href={href} className={openAlerts ? "btn-primary" : "btn-outline"}>
          {openAlerts ? "Review decisions" : noData ? "Upload a clip" : "Open digital twin"}
        </Link>
      </div>
    </section>
  );
}
