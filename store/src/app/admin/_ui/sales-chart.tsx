import type { DailySales } from "@/server/admin-stats";
import { formatMoney } from "@/lib/money";

/** Daily sales as thin bars. Hover a day for its numbers; the table below says the same in words. */
export function SalesChart({ series, currency }: { series: DailySales[]; currency: string }) {
  const W = 720;
  const H = 220;
  const pad = { top: 12, right: 8, bottom: 26, left: 52 };
  const max = Math.max(...series.map((d) => d.revenueCents), 0);
  const step = niceStep(max / 3);
  const top = Math.max(step * 3, step);
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;
  const slot = plotW / series.length;
  const barW = Math.max(3, Math.min(18, slot - 4));
  const y = (v: number) => pad.top + plotH - (top ? (v / top) * plotH : 0);
  const money = (c: number) => formatMoney(c, currency).replace(/\.00$/, "");
  const label = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-CA", { month: "short", day: "numeric", timeZone: "UTC" });

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Sales per day">
        {[0, 1, 2, 3].map((i) => (
          <g key={i}>
            <line x1={pad.left} x2={W - pad.right} y1={y(step * i)} y2={y(step * i)} stroke={i === 0 ? "#d4d4d8" : "#f0f0f2"} />
            <text x={pad.left - 8} y={y(step * i) + 4} textAnchor="end" className="fill-neutral-400 text-[11px]">
              {money(step * i)}
            </text>
          </g>
        ))}
        {series.map((d, i) => {
          const x = pad.left + i * slot + (slot - barW) / 2;
          const h = Math.max(0, y(0) - y(d.revenueCents));
          const r = Math.min(4, barW / 2, h);
          const last = i === series.length - 1;
          return (
            <g key={d.day} className="group">
              <title>{`${label(d.day)}: ${money(d.revenueCents)} · ${d.orders} order${d.orders === 1 ? "" : "s"}`}</title>
              <rect x={pad.left + i * slot} y={pad.top} width={slot} height={plotH} fill="transparent" className="group-hover:fill-neutral-100" />
              {h > 0 && (
                <path
                  d={`M${x},${y(0)} V${y(0) - h + r} Q${x},${y(0) - h} ${x + r},${y(0) - h} H${x + barW - r} Q${x + barW},${y(0) - h} ${x + barW},${y(0) - h + r} V${y(0)} Z`}
                  className={last ? "fill-accent-500" : "fill-night-600 group-hover:fill-night-700"}
                />
              )}
              {(i % 5 === (series.length - 1) % 5 || last) && (
                <text x={pad.left + i * slot + slot / 2} y={H - 8} textAnchor="middle" className="fill-neutral-400 text-[11px]">
                  {last ? "Today" : label(d.day)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-xs text-neutral-500">Show as a table</summary>
        <table className="mt-2 w-full text-left text-xs">
          <thead className="text-neutral-500">
            <tr>
              <th className="py-1">Day</th>
              <th>Orders</th>
              <th className="text-right">Sales</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-black/5">
            {[...series].reverse().map((d) => (
              <tr key={d.day}>
                <td className="py-1">{label(d.day)}</td>
                <td>{d.orders}</td>
                <td className="text-right tabular-nums">{money(d.revenueCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

/** 1, 2 or 5 times a power of ten, at least `raw` (in cents; never under $1). */
function niceStep(raw: number) {
  if (raw <= 100) return 100;
  const p = 10 ** Math.floor(Math.log10(raw));
  for (const m of [1, 2, 5, 10]) if (m * p >= raw) return m * p;
  return 10 * p;
}
