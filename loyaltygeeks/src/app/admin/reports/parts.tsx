import Link from "next/link";
import { change, niceMax, PERIODS, type PeriodKey, type Trend } from "@/lib/business-reports";
import { Badge } from "@/components/ui";

/** Period picker. `href` builds the link for a period, keeping the page's other choices. */
export function PeriodPicker({ value, href }: { value: PeriodKey; href: (p: PeriodKey) => string }) {
  return (
    <nav className="flex flex-wrap gap-1" aria-label="Report period">
      {(Object.keys(PERIODS) as PeriodKey[]).map((p) => (
        <Link
          key={p}
          href={href(p)}
          aria-current={p === value ? "true" : undefined}
          className={`rounded-full px-3 py-1.5 text-xs font-semibold ${p === value ? "bg-brand-600 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"}`}
        >
          {PERIODS[p].label}
        </Link>
      ))}
    </nav>
  );
}

const TRENDS: Record<Trend, { label: string; tone: "green" | "gray" | "amber" | "red" | "blue" }> = {
  growing: { label: "Growing", tone: "green" },
  steady: { label: "Steady", tone: "gray" },
  slowing: { label: "Slowing", tone: "amber" },
  quiet: { label: "Gone quiet", tone: "red" },
  started: { label: "Just started", tone: "blue" },
  none: { label: "No orders yet", tone: "gray" },
};

export function TrendBadge({ trend, everOrdered }: { trend: Trend; everOrdered?: boolean }) {
  const t = TRENDS[trend];
  return <Badge tone={t.tone}>{trend === "none" && everOrdered ? "No recent orders" : t.label}</Badge>;
}

/** "▲ 12%" against the period before. Nothing to compare with shows as a dash or "new". */
export function Change({ now, before }: { now: number; before: number }) {
  const pct = change(now, before);
  if (pct === null) return <span className="text-slate-400">{now > 0 ? "new" : "–"}</span>;
  if (pct === 0) return <span className="text-slate-500">no change</span>;
  return (
    <span className={`whitespace-nowrap font-medium ${pct > 0 ? "text-emerald-700" : "text-red-700"}`}>
      <span aria-hidden="true">{pct > 0 ? "▲" : "▼"}</span>
      <span className="sr-only">{pct > 0 ? "up" : "down"}</span> {Math.abs(pct).toLocaleString("en-US")}%
    </span>
  );
}

export type Bar = { label: string; value: number };

/** One series as columns, with a value on hover. Every number is also in the table under the charts. */
export function BarChart({ title, bars, format, axis }: { title: string; bars: Bar[]; format: (n: number) => string; axis: (n: number) => string }) {
  const top = niceMax(Math.max(0, ...bars.map((b) => b.value)));
  const empty = bars.every((b) => b.value === 0);
  const total = bars.reduce((s, b) => s + b.value, 0);
  return (
    <figure>
      <figcaption className="mb-3 text-sm font-semibold text-slate-900">{title}</figcaption>
      <div className="flex gap-2" role="img" aria-label={`${title}: ${format(total)} in total. Numbers are in the table below the charts.`}>
        <div className="flex h-36 w-12 shrink-0 flex-col justify-between text-right text-[11px] leading-none text-slate-500 tabular-nums">
          <span>{axis(top)}</span>
          <span>0</span>
        </div>
        <div className="relative flex h-36 min-w-0 flex-1 items-end border-t border-b border-t-slate-100 border-b-slate-300">
          {empty && <span className="absolute inset-0 grid place-items-center text-xs text-slate-400">Nothing in this period</span>}
          {bars.map((b, i) => (
            <div key={b.label} className="group relative flex h-full min-w-0 flex-1 items-end justify-center px-px">
              <div
                className="w-full max-w-6 rounded-t bg-brand-600 group-hover:bg-brand-400"
                style={{ height: `${(Math.max(0, b.value) / top) * 100}%`, minHeight: b.value > 0 ? 2 : 0 }}
              />
              <div
                className={`pointer-events-none absolute bottom-full z-10 mb-1 hidden rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs whitespace-nowrap text-slate-300 shadow-lg group-hover:block ${i < bars.length / 2 ? "left-0" : "right-0"}`}
              >
                <b className="text-white">{format(b.value)}</b> {b.label}
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="mt-1.5 flex justify-between pl-14 text-[11px] text-slate-500">
        <span>{bars[0]?.label}</span>
        <span>{bars.at(-1)?.label}</span>
      </div>
    </figure>
  );
}
