import { Section } from "@/components/console/ui";

/** Grey outlines of the real page, so nothing jumps when the data arrives. */
const bar = "animate-pulse rounded-md bg-line/70 motion-reduce:animate-none";

export function TrendSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading the trend">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="panel kpi" style={{ minHeight: 171 }}>
            <span className={`${bar} h-4 w-2/3`} />
            <span className={`${bar} h-9 w-1/2`} />
            <span className={`${bar} h-3 w-3/4`} />
          </div>
        ))}
      </div>
      <Section title="Risk and people over time" hint={<span className={`${bar} inline-block h-3 w-56 align-middle`} />}>
        <div className={`${bar} h-[260px] w-full !rounded-xl sm:h-[310px]`} />
        <div className="mt-3 flex h-5 items-center gap-5">
          <span className={`${bar} h-3 w-28`} />
          <span className={`${bar} h-3 w-32`} />
          <span className={`${bar} h-3 w-36`} />
        </div>
        <span className={`${bar} mt-2 block h-3 w-4/5`} />
        <span className={`${bar} mt-2 block h-3 w-3/5`} style={{ marginBottom: 15 }} />
      </Section>
    </div>
  );
}

export function HotspotSkeleton() {
  return (
    <Section title="Hotspots" hint={<span className={`${bar} inline-block h-3 w-72 align-middle`} />} flush>
      <ol className="divide-y divide-line" aria-busy="true" aria-label="Loading hotspots">
        {[0, 1, 2].map((i) => (
          <li key={i} style={{ minHeight: 74 }} className="grid grid-cols-[1.75rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2 px-4 py-3.5 sm:grid-cols-[1.75rem_minmax(0,1.4fr)_minmax(0,1fr)_5.5rem_9rem] sm:px-5">
            <span className={`${bar} h-6 w-5`} />
            <span className="min-w-0 space-y-2">
              <span className={`${bar} block h-4 w-40`} />
              <span className={`${bar} block h-3 w-64 max-w-full`} />
            </span>
            <span className={`${bar} col-span-2 h-2 rounded-full sm:col-span-1`} />
            <span className={`${bar} hidden h-8 w-16 sm:block`} />
            <span className={`${bar} hidden h-7 w-28 sm:block sm:justify-self-end`} />
          </li>
        ))}
      </ol>
    </Section>
  );
}
