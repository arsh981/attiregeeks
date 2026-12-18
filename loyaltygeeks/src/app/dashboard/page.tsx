import Link from "next/link";
import { requireAuth } from "@/lib/auth";
import { flashFrom } from "@/lib/forms";
import { formatMoney } from "@/lib/loyalty";
import { getOrders, getOverview } from "@/server/queries";
import { Badge, Card, Empty, Flash, PageHeader, Stat, Table, Td } from "@/components/ui";
import { StatusBadge } from "./orders/status";

export default async function Overview({ searchParams }: PageProps<"/dashboard">) {
  const auth = await requireAuth();
  const flash = flashFrom(await searchParams);
  const { today, cust, rev, byLocation } = await getOverview(auth);
  const recent = await getOrders(auth, { limit: 8 });

  return (
    <>
      <PageHeader title={`Hi ${auth.user.name.split(" ")[0]}`} subtitle={`Here's how ${auth.org.name} is doing.`} />
      <Flash {...flash} />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat icon="bag" label="Orders today" value={today.n} hint={`${formatMoney(today.revenue, auth.org.currency)} in sales`} />
        <Stat icon="users" tone="sky" label="Customers" value={cust.total} hint={`${cust.newThisWeek} new this week · ${cust.optedIn} opted in`} />
        <Stat icon="gift" tone="green" label="Points outstanding" value={cust.outstanding.toLocaleString()} hint="Owed to customers as rewards" />
        <Stat
          icon="star"
          tone="amber"
          label="Rating (30 days)"
          value={rev.avg ? `${rev.avg} ★` : "—"}
          hint={
            rev.needsReply ? (
              <Link href="/dashboard/reviews" className="text-brand-600">
                {rev.needsReply} review{rev.needsReply === 1 ? "" : "s"} need a reply
              </Link>
            ) : (
              `${rev.n} reviews`
            )
          }
        />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card title="Locations, last 7 days">
          <Table head={["Location", "Orders", "Online", "Sales"]}>
            {byLocation.map((l) => (
              <tr key={l.id}>
                <Td className="font-medium">{l.name}</Td>
                <Td>{l.orders}</Td>
                <Td>{l.online}</Td>
                <Td>{formatMoney(l.revenue, auth.org.currency)}</Td>
              </tr>
            ))}
          </Table>
        </Card>
        <Card
          title="Recent orders"
          actions={
            <Link href="/dashboard/orders" className="text-sm text-brand-600">
              All orders →
            </Link>
          }
        >
          {recent.length === 0 ? (
            <Empty>
              No orders yet. <Link href="/dashboard/menu" className="text-brand-600">Add your menu</Link> and share your{" "}
              <Link href={`/s/${auth.org.slug}`} className="text-brand-600">ordering page</Link>.
            </Empty>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm">
              {recent.map(({ order, location, customer }) => (
                <li key={order.id} className="flex items-center justify-between gap-3 py-3">
                  <div>
                    <span className="font-medium">#{order.number}</span> {customer?.name ?? order.pickupName ?? "Guest"}
                    <span className="ml-2 text-slate-400">{location}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone={order.channel === "online" ? "blue" : "gray"}>{order.channel === "online" ? "Online" : "In store"}</Badge>
                    <StatusBadge status={order.status} />
                    <span className="w-16 text-right font-semibold tabular-nums">{formatMoney(order.totalCents, auth.org.currency)}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
