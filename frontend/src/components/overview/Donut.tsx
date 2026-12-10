import { ReactNode } from "react";

export type Slice = { label: string; value: number; color: string };

/** Ring chart with the total in the middle and a legend beside it. */
export function Donut({ slices, total, caption, legendValue }: { slices: Slice[]; total: ReactNode; caption: string; legendValue?: (s: Slice, share: number) => ReactNode }) {
  const sum = slices.reduce((a, s) => a + s.value, 0);
  const r = 54;
  const c = 2 * Math.PI * r;
  let used = 0;

  return (
    <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-4">
      <div className="relative h-40 w-40 shrink-0">
        <svg viewBox="0 0 140 140" className="h-full w-full -rotate-90" aria-hidden>
          <circle cx="70" cy="70" r={r} fill="none" stroke="rgb(var(--c-line))" strokeWidth="18" />
          {sum > 0 &&
            slices.map((s) => {
              const len = (s.value / sum) * c;
              const offset = -used;
              used += len;
              return len > 0 ? (
                <circle key={s.label} cx="70" cy="70" r={r} fill="none" stroke={s.color} strokeWidth="18" strokeDasharray={`${len} ${c - len}`} strokeDashoffset={offset} />
              ) : null;
            })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="font-display text-3xl font-semibold leading-none text-ink">{total}</span>
          <span className="mt-1 text-xs text-mist">{caption}</span>
        </div>
      </div>
      <ul className="min-w-[9rem] flex-1 space-y-2">
        {slices.map((s) => {
          const share = sum ? Math.round((s.value / sum) * 100) : 0;
          return (
            <li key={s.label} className="flex items-center gap-2 text-sm">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: s.color }} />
              <span className="min-w-0 flex-1 truncate text-ink">{s.label}</span>
              <span className="text-mist">{legendValue ? legendValue(s, share) : `${share}%`}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
