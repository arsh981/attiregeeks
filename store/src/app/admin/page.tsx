import Link from "next/link";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin-auth";
import { formatMoney } from "@/lib/money";
import { dashboardStats, percentChange } from "@/server/admin-stats";
import { setupWarnings } from "./setup/checks";
import { Badge, Card, EmptyState, PageHeader, StatCard, Thumb, buttonClass, secondaryButtonClass } from "./_ui/kit";
import { Icon } from "./_ui/icons";
import { SalesChart } from "./_ui/sales-chart";

export const metadata = { title: "Overview", robots: { index: false } };

export default async function AdminOverview({ searchParams }: PageProps<"/admin">) {
  await requireAdmin();
  // Old bookmarks and alert links pointed at /admin?tab=… for the order list.
  const { tab } = await searchParams;
  if (typeof tab === "string") redirect(`/admin/orders?tab=${encodeURIComponent(tab)}`);

  const s = await dashboardStats();
  const warnings = setupWarnings();
  const money = (c: number) => formatMoney(c, s.currency);
  const hour = Number(new Intl.DateTimeFormat("en-CA", { timeZone: s.timeZone, hour: "numeric", hourCycle: "h23" }).format(new Date()));
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  const attention = [
    s.attention.toShip > 0 && { href: "/admin/orders?tab=ship", icon: "truck" as const, text: `${s.attention.toShip} order${s.attention.toShip === 1 ? "" : "s"} to ship by hand`, tone: "amber" as const },
    s.attention.printfulProblems > 0 && { href: "/admin/orders?tab=attention", icon: "alert" as const, text: `${s.attention.printfulProblems} Printful problem${s.attention.printfulProblems === 1 ? "" : "s"}`, tone: "red" as const },
    s.attention.pendingReviews > 0 && { href: "/admin/reviews", icon: "reviews" as const, text: `${s.attention.pendingReviews} review${s.attention.pendingReviews === 1 ? "" : "s"} waiting for approval`, tone: "amber" as const },
    warnings.length > 0 && { href: "/admin/setup", icon: "setup" as const, text: `${warnings.length} setup item${warnings.length === 1 ? "" : "s"} missing: ${warnings.slice(0, 3).join(", ")}${warnings.length > 3 ? "…" : ""}`, tone: "neutral" as const },
  ].filter(Boolean) as { href: string; icon: "truck" | "alert" | "reviews" | "setup"; text: string; tone: "amber" | "red" | "neutral" }[];

  return (
    <>
      <PageHeader
        title={greeting}
        description={`Here's how the store is doing. Sales are paid orders in ${s.currency.toUpperCase()}, by ${s.timeZone.split("/").pop()?.replace("_", " ")} time.`}
        actions={
          <>
            <Link href="/admin/orders" className={secondaryButtonClass}>
              <Icon name="orders" className="size-4" /> Orders
            </Link>
            <Link href="/admin/products" className={buttonClass}>
              <Icon name="sync" className="size-4" /> Sync products
            </Link>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Sales today" value={money(s.today.revenueCents)} sub={`${s.today.orders} order${s.today.orders === 1 ? "" : "s"}`} icon="home" />
        <StatCard label="Last 7 days" value={money(s.week.revenueCents)} sub={`${s.week.orders} order${s.week.orders === 1 ? "" : "s"}`} icon="orders" />
        <StatCard
          label="Last 30 days"
          value={money(s.month.revenueCents)}
          change={percentChange(s.month.revenueCents, s.previousMonth.revenueCents)}
          sub={s.previousMonth.orders ? "vs the 30 days before" : `${s.month.orders} order${s.month.orders === 1 ? "" : "s"}`}
          icon="arrowUp"
        />
        <StatCard
          label="Average order"
          value={money(s.month.averageCents)}
          change={percentChange(s.month.averageCents, s.previousMonth.averageCents)}
          sub="last 30 days"
          icon="products"
        />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3 lg:items-start">
        <Card title="Sales, last 30 days" description={`${s.month.orders} paid order${s.month.orders === 1 ? "" : "s"} · ${money(s.month.revenueCents)}`} className="lg:col-span-2">
          <SalesChart series={s.series} currency={s.currency} />
        </Card>

        <Card title="Needs attention">
          {attention.length ? (
            <ul className="space-y-2">
              {attention.map((a) => (
                <li key={a.href}>
                  <Link href={a.href} className="flex items-start gap-3 rounded-xl border border-black/[0.06] p-3 text-sm hover:bg-neutral-50">
                    <span className={`grid size-8 shrink-0 place-items-center rounded-lg ${a.tone === "red" ? "bg-red-50 text-red-600" : a.tone === "amber" ? "bg-amber-50 text-amber-700" : "bg-neutral-100 text-neutral-600"}`}>
                      <Icon name={a.icon} className="size-4" />
                    </span>
                    <span className="pt-1.5">{a.text}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="All caught up">Nothing to ship by hand, no Printful problems and no reviews waiting.</EmptyState>
          )}
          <div className="mt-5 grid grid-cols-2 gap-3 border-t border-black/[0.06] pt-4 text-sm">
            <Link href="/admin/customers" className="rounded-xl bg-neutral-50 p-3 hover:bg-neutral-100">
              <div className="text-xs text-neutral-500">Customer accounts</div>
              <div className="text-lg font-bold tabular-nums">{s.audience.customers}</div>
              <div className="text-xs text-neutral-500">+{s.audience.newCustomers} in 30 days</div>
            </Link>
            <Link href="/admin/subscribers" className="rounded-xl bg-neutral-50 p-3 hover:bg-neutral-100">
              <div className="text-xs text-neutral-500">Subscribers</div>
              <div className="text-lg font-bold tabular-nums">{s.audience.subscribers}</div>
              <div className="text-xs text-neutral-500">+{s.audience.newSubscribers} in 30 days</div>
            </Link>
          </div>
        </Card>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3 lg:items-start">
        <Card title="Recent orders" padded={false} className="lg:col-span-2" actions={<Link href="/admin/orders" className="text-sm font-medium text-neutral-600 hover:text-ink">View all →</Link>}>
          {s.recentOrders.length ? (
            <ul className="divide-y divide-black/[0.06]">
              {s.recentOrders.map((o) => (
                <li key={o.number}>
                  <Link href={`/admin/orders/${o.number}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-sm hover:bg-neutral-50">
                    <span className="w-16 font-semibold">#{o.number}</span>
                    <span className="min-w-0 flex-1 truncate">{o.shippingAddress?.name ?? o.email}</span>
                    {o.paymentStatus === "refunded" && <Badge>refunded</Badge>}
                    <span className="text-neutral-500">{o.paidAt?.toLocaleDateString("en-CA", { month: "short", day: "numeric", timeZone: s.timeZone })}</span>
                    <span className="w-24 text-right font-medium tabular-nums">{formatMoney(o.totalCents, o.currency)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon="orders" title="No orders yet">Paid orders show up here as soon as Stripe confirms them.</EmptyState>
          )}
        </Card>

        <div className="space-y-6">
          <Card title="Top sellers" description="Units sold, last 30 days">
            {s.topProducts.length ? (
              <ol className="space-y-3">
                {s.topProducts.map((p, i) => (
                  <li key={p.title} className="flex items-center gap-3 text-sm">
                    <span className="w-4 text-xs text-neutral-400">{i + 1}</span>
                    <Thumb src={p.image} />
                    <span className="min-w-0 flex-1 truncate">{p.title}</span>
                    <span className="text-right">
                      <span className="block font-semibold tabular-nums">{p.units}</span>
                      <span className="block text-xs text-neutral-500 tabular-nums">{money(p.revenueCents)}</span>
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-sm text-neutral-500">No sales in the last 30 days yet.</p>
            )}
          </Card>
          <Card title="Most viewed" description="By signed-in shoppers, last 30 days">
            {s.mostViewed.length ? (
              <ol className="space-y-3">
                {s.mostViewed.map((p) => (
                  <li key={p.handle} className="flex items-center gap-3 text-sm">
                    <Thumb src={p.image} />
                    <a href={`/products/${p.handle}`} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate hover:underline">
                      {p.title}
                    </a>
                    <span className="inline-flex items-center gap-1 text-neutral-500 tabular-nums">
                      <Icon name="eye" className="size-3.5" />
                      {p.views}
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-sm text-neutral-500">No views recorded yet. Views count when a signed-in customer opens a product.</p>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
