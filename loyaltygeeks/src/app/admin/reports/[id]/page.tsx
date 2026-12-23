import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { requirePlatformAdmin } from "@/lib/auth";
import { parsePeriod, PERIODS, trend } from "@/lib/business-reports";
import { formatMoney } from "@/lib/loyalty";
import { businessReport, type Bucket } from "@/server/business-reports";
import { listBusinesses } from "@/server/platform";
import { isUuid } from "@/server/wallet";
import { Badge, Button, Card, Empty, PageHeader, Stars, Stat, Table, Td } from "@/components/ui";
import { openBusinessAction } from "../../actions";
import { DeleteBusinessButton } from "../../forms";
import { AdminHeader } from "../../header";
import { AccessBadge } from "../../status";
import { BarChart, Change, PeriodPicker, TrendBadge } from "../parts";

export const metadata: Metadata = { title: "Business report", robots: { index: false, follow: false } };

const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const span = (b: Bucket) => (b.from === b.to ? day(b.from) : `${day(b.from)} – ${day(b.to)}`);
const num = (n: number) => n.toLocaleString("en-US");
const short = (n: number) => new Intl.NumberFormat("en-US", { notation: n >= 10_000 ? "compact" : "standard" }).format(n);

/** One business over time, for platform admins. */
export default async function BusinessReportPage({ params, searchParams }: PageProps<"/admin/reports/[id]">) {
  const auth = await requirePlatformAdmin();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const [b] = await listBusinesses(id);
  if (!b) notFound();
  const period = parsePeriod((await searchParams).period);
  const r = await businessReport(id, period);
  const { now, before } = r;
  const money = (cents: number) => formatMoney(cents, b.currency);
  const bars = (f: (x: Bucket) => number) => r.buckets.map((x) => ({ label: span(x), value: f(x) }));
  const weekly = PERIODS[period].bucketDays > 1;

  return (
    <div className="min-h-screen bg-slate-50">
      <AdminHeader email={auth.user.email} tab="reports" />
      <main className="mx-auto max-w-7xl px-4 py-8 md:px-8 md:py-10">
        <Link href={`/admin/reports?period=${period}`} className="mb-3 inline-block text-sm font-semibold text-brand-600 hover:underline">
          ← All businesses
        </Link>
        <PageHeader
          title={b.name}
          subtitle={
            <span className="flex flex-wrap items-center gap-2">
              <AccessBadge b={b} />
              <TrendBadge trend={trend(now.orders, before.orders)} everOrdered={b.hasOrders} />
              <span>
                {b.ownerName ?? "No owner"}
                {b.ownerEmail && ` · ${b.ownerEmail}`} · Joined {b.createdAt} · Last login {b.lastLogin ?? "never"}
              </span>
            </span>
          }
          actions={
            <div className="flex flex-wrap items-center gap-3">
              <PeriodPicker value={period} href={(p) => `/admin/reports/${id}?period=${p}`} />
              <form action={openBusinessAction}>
                <input type="hidden" name="orgId" value={b.id} />
                <Button>Open dashboard</Button>
              </form>
            </div>
          }
        />

        <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
          <Stat icon="coins" tone="amber" label="Sales" value={<span className="text-xl sm:text-3xl">{money(now.salesCents)}</span>} hint={<Change now={now.salesCents} before={before.salesCents} />} />
          <Stat icon="bag" label="Orders" value={num(now.orders)} hint={<Change now={now.orders} before={before.orders} />} />
          <Stat
            icon="users"
            tone="sky"
            label="New customers"
            value={num(now.newCustomers)}
            hint={
              <>
                <Change now={now.newCustomers} before={before.newCustomers} /> · {num(r.totalCustomers)} in total
              </>
            }
          />
          <Stat
            icon="sparkle"
            label="Points given"
            value={num(now.pointsGiven)}
            hint={
              <>
                <Change now={now.pointsGiven} before={before.pointsGiven} /> · {num(r.pointsOutstanding)} not used yet
              </>
            }
          />
          <Stat icon="gift" tone="green" label="Rewards used" value={num(now.rewardsUsed)} hint={<Change now={now.rewardsUsed} before={before.rewardsUsed} />} />
          <Stat
            icon="star"
            tone="amber"
            label="Rating"
            value={now.rating === null ? "–" : `${now.rating.toFixed(1)} ★`}
            hint={`${num(now.reviews)} review${now.reviews === 1 ? "" : "s"}${before.rating === null ? "" : `, ${before.rating.toFixed(1)} ★ before`}`}
          />
        </div>
        <p className="mt-3 text-xs text-slate-500">
          Last {PERIODS[period].label}, compared with the {PERIODS[period].label} before.
        </p>

        <Card title={weekly ? "Week by week" : "Day by day"} className="mt-6">
          <div className="grid gap-x-10 gap-y-8 lg:grid-cols-2">
            <BarChart title="Sales" bars={bars((x) => x.salesCents)} format={money} axis={(n) => money(n).replace(/\.00$/, "")} />
            <BarChart title="Orders" bars={bars((x) => x.orders)} format={num} axis={short} />
            <BarChart title="New customers" bars={bars((x) => x.newCustomers)} format={num} axis={short} />
            <BarChart title="Points given" bars={bars((x) => x.pointsGiven)} format={num} axis={short} />
          </div>
          <details className="mt-6">
            <summary className="cursor-pointer text-sm font-semibold text-brand-600">See the numbers</summary>
            <div className="mt-3">
              <Table head={[weekly ? "Week" : "Day", "Sales", "Orders", "New customers", "Points given", "Rewards used"]}>
                {r.buckets.toReversed().map((x) => (
                  <tr key={x.from} className="tabular-nums">
                    <Td className="whitespace-nowrap">{span(x)}</Td>
                    <Td>{money(x.salesCents)}</Td>
                    <Td>{num(x.orders)}</Td>
                    <Td>{num(x.newCustomers)}</Td>
                    <Td>{num(x.pointsGiven)}</Td>
                    <Td>{num(x.rewardsUsed)}</Td>
                  </tr>
                ))}
              </Table>
            </div>
          </details>
        </Card>

        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <Card title="Locations" className="min-w-0">
            {r.locations.length === 0 ? (
              <Empty>No locations yet.</Empty>
            ) : (
              <Table head={["Location", "Orders", "Online", "Sales"]}>
                {r.locations.map((l) => (
                  <tr key={l.id} className="tabular-nums">
                    <Td className="font-medium">
                      {l.name} {l.isFranchise && <Badge tone="brand">Franchise</Badge>}
                    </Td>
                    <Td>{num(l.orders)}</Td>
                    <Td>{num(l.online)}</Td>
                    <Td className="whitespace-nowrap">{money(l.salesCents)}</Td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
          <Card title="Latest reviews" className="min-w-0">
            {r.reviews.length === 0 ? (
              <Empty>No reviews yet.</Empty>
            ) : (
              <ul className="divide-y divide-slate-100 text-sm">
                {r.reviews.map((v) => (
                  <li key={v.id} className="py-3 first:pt-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Stars n={v.rating} />
                      <span className="font-medium">{v.author ?? "Customer"}</span>
                      <span className="text-xs text-slate-500">{v.on}</span>
                      <span className="ml-auto">{v.replied ? <Badge tone="green">Replied</Badge> : <Badge tone="amber">Needs a reply</Badge>}</span>
                    </div>
                    {v.body && <p className="mt-1 line-clamp-3 text-slate-600">{v.body}</p>}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <Card title="Delete this business" className="mt-6">
          <p className="-mt-2 mb-3 text-sm text-slate-500">
            Turns the business off for everyone. You can restore it for 1 month, then its data is erased for good. To stop access without a time limit, pause it on the{" "}
            <Link href="/admin?view=all#accounts" className="font-semibold text-brand-600 hover:underline">
              Businesses page
            </Link>{" "}
            instead.
          </p>
          <DeleteBusinessButton orgId={b.id} name={b.name} />
        </Card>
      </main>
    </div>
  );
}
