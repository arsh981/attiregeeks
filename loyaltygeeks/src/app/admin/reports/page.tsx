import Link from "next/link";
import type { Metadata } from "next";
import { requirePlatformAdmin } from "@/lib/auth";
import { DEFAULT_PERIOD, parsePeriod, PERIODS, trend, type PeriodKey } from "@/lib/business-reports";
import { formatMoney } from "@/lib/loyalty";
import { allBusinessReports } from "@/server/business-reports";
import { listBusinesses } from "@/server/platform";
import { Card, Empty, PageHeader, Stat, Table, Td } from "@/components/ui";
import { AdminHeader } from "../header";
import { lux } from "../../lux";
import { AccessBadge } from "../status";
import { Change, PeriodPicker, TrendBadge } from "./parts";

export const metadata: Metadata = { title: "Business reports", robots: { index: false, follow: false } };

const SORTS = ["orders", "sales", "customers", "points", "rating", "name"] as const;
type Sort = (typeof SORTS)[number];

const href = (period: PeriodKey, sort: Sort) => {
  const q = new URLSearchParams();
  if (period !== DEFAULT_PERIOD) q.set("period", period);
  if (sort !== "orders") q.set("sort", sort);
  return `/admin/reports${q.size ? `?${q}` : ""}`;
};

/** How every business on the platform is doing, side by side. */
export default async function ReportsPage({ searchParams }: PageProps<"/admin/reports">) {
  const auth = await requirePlatformAdmin();
  const sp = await searchParams;
  const period = parsePeriod(sp.period);
  const sort = SORTS.find((s) => s === sp.sort) ?? "orders";
  const [businesses, reports] = await Promise.all([listBusinesses(), allBusinessReports(period)]);
  const rows = businesses.flatMap((b) => {
    const r = reports.get(b.id);
    return r ? [{ b, ...r }] : []; // a business created between the two reads
  });

  const by: Record<Sort, (r: (typeof rows)[number]) => number> = {
    orders: (r) => r.now.orders,
    sales: (r) => r.now.salesCents,
    customers: (r) => r.now.newCustomers,
    points: (r) => r.now.pointsGiven,
    rating: (r) => r.now.rating ?? 0,
    name: () => 0,
  };
  rows.sort((x, y) => by[sort](y) - by[sort](x) || x.b.name.localeCompare(y.b.name));

  const sum = (f: (r: (typeof rows)[number]) => number) => rows.reduce((s, r) => s + f(r), 0);
  const orders = sum((r) => r.now.orders);
  const newCustomers = sum((r) => r.now.newCustomers);
  // Businesses can use different currencies, which can't be added together.
  const sales = new Map<string, number>();
  for (const r of rows) if (r.now.salesCents) sales.set(r.b.currency, (sales.get(r.b.currency) ?? 0) + r.now.salesCents);
  const salesByCurrency = [...sales].sort((a, b) => b[1] - a[1]);
  const trading = rows.filter((r) => r.now.orders > 0).length;
  const quiet = rows.filter((r) => trend(r.now.orders, r.before.orders) === "quiet").length;

  const head = (label: string, s: Sort) => (
    <Link href={href(period, s)} aria-current={s === sort ? "true" : undefined} className={s === sort ? "text-brand-700" : "hover:text-slate-900"}>
      {label}
      {s === sort && <span aria-hidden="true"> {s === "name" ? "↑" : "↓"}</span>}
    </Link>
  );

  return (
    <div className={`${lux} min-h-screen bg-slate-50`}>
      <AdminHeader email={auth.user.email} tab="reports" />
      <main className="mx-auto max-w-7xl px-4 py-8 md:px-8 md:py-10">
        <PageHeader
          title="Business reports"
          subtitle={`How every business did in the last ${PERIODS[period].label}, compared with the ${PERIODS[period].label} before.`}
          actions={<PeriodPicker value={period} href={(p) => href(p, sort)} />}
        />
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Stat
            icon="check"
           
            label="Businesses with orders"
            value={`${trading} of ${rows.length}`}
            hint={quiet ? `${quiet} went quiet` : "None went quiet"}
          />
          <Stat icon="bag" label="Orders" value={orders.toLocaleString("en-US")} hint={<Change now={orders} before={sum((r) => r.before.orders)} />} />
          <Stat
            icon="coins"
           
            label="Sales"
            value={
              salesByCurrency.length <= 1 ? (
                <span className="text-xl sm:text-3xl">{formatMoney(salesByCurrency[0]?.[1] ?? 0, salesByCurrency[0]?.[0])}</span>
              ) : (
                <span className="block text-lg leading-snug">
                  {salesByCurrency.map(([cur, cents]) => (
                    <span key={cur} className="block">
                      {formatMoney(cents, cur)} <span className="text-xs font-medium text-slate-500">{cur.toUpperCase()}</span>
                    </span>
                  ))}
                </span>
              )
            }
            hint={salesByCurrency.length === 1 ? salesByCurrency[0]![0].toUpperCase() : undefined}
          />
          <Stat
            icon="users"
           
            label="New customers"
            value={newCustomers.toLocaleString("en-US")}
            hint={<Change now={newCustomers} before={sum((r) => r.before.newCustomers)} />}
          />
        </div>

        <Card title={`All businesses (${rows.length})`} className="mt-6">
          {rows.length === 0 ? (
            <Empty>No businesses yet.</Empty>
          ) : (
            <Table
              head={[
                head("Business", "name"),
                "Progress",
                head("Orders", "orders"),
                head("Sales", "sales"),
                head("New customers", "customers"),
                head("Points given", "points"),
                head("Reviews", "rating"),
                "",
              ]}
            >
              {rows.map(({ b, now, before, totalCustomers }) => (
                <tr key={b.id}>
                  <Td>
                    <Link href={`/admin/reports/${b.id}?period=${period}`} className="font-semibold text-slate-900 hover:text-brand-700 hover:underline">
                      {b.name}
                    </Link>
                    <div className="mt-1">
                      <AccessBadge b={b} />
                    </div>
                  </Td>
                  <Td>
                    <TrendBadge trend={trend(now.orders, before.orders)} everOrdered={b.hasOrders} />
                  </Td>
                  <Td className="whitespace-nowrap tabular-nums">
                    {now.orders.toLocaleString("en-US")}
                    <div className="text-xs">
                      <Change now={now.orders} before={before.orders} />
                    </div>
                  </Td>
                  <Td className="whitespace-nowrap tabular-nums">
                    {formatMoney(now.salesCents, b.currency)}
                    <div className="text-xs">
                      <Change now={now.salesCents} before={before.salesCents} />
                    </div>
                  </Td>
                  <Td className="whitespace-nowrap tabular-nums">
                    {now.newCustomers.toLocaleString("en-US")}
                    <div className="text-xs text-slate-500">{totalCustomers.toLocaleString("en-US")} in total</div>
                  </Td>
                  <Td className="whitespace-nowrap tabular-nums">
                    {now.pointsGiven.toLocaleString("en-US")}
                    <div className="text-xs text-slate-500">
                      {now.rewardsUsed.toLocaleString("en-US")} reward{now.rewardsUsed === 1 ? "" : "s"} used
                    </div>
                  </Td>
                  <Td className="whitespace-nowrap tabular-nums">
                    {now.rating === null ? <span className="text-slate-400">–</span> : `${now.rating.toFixed(1)} ★`}
                    {now.reviews > 0 && (
                      <div className="text-xs text-slate-500">
                        {now.reviews} review{now.reviews === 1 ? "" : "s"}
                      </div>
                    )}
                  </Td>
                  <Td>
                    <Link href={`/admin/reports/${b.id}?period=${period}`} className="whitespace-nowrap text-sm font-semibold text-brand-600 hover:underline">
                      Full report →
                    </Link>
                  </Td>
                </tr>
              ))}
            </Table>
          )}
          <p className="mt-4 text-xs text-slate-500">
            Progress compares orders with the period before: growing is up 10% or more, slowing is down 10% or more. Sales leave out cancelled, unpaid
            online and refunded orders.
          </p>
        </Card>
      </main>
    </div>
  );
}
