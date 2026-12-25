import Link from "next/link";
import Form from "next/form";
import { requireAuth } from "@/lib/auth";
import { flashFrom } from "@/lib/forms";
import { currencySymbol, formatMoney } from "@/lib/loyalty";
import { canAddAtDesk } from "@/server/desk";
import { getLocations, getOrders } from "@/server/queries";
import { Badge, Button, Card, Empty, Field, Flash, Input, PageHeader, Select } from "@/components/ui";
import { inStoreSale, updateOrderStatus } from "../actions";
import { StatusBadge } from "./status";
import { AutoRefresh } from "@/components/auto-refresh";

const NEXT: Record<string, { status: string; label: string } | undefined> = {
  received: { status: "preparing", label: "Start preparing" },
  preparing: { status: "ready", label: "Mark ready" },
  ready: { status: "completed", label: "Picked up" },
};

export default async function OrdersPage({ searchParams }: PageProps<"/dashboard/orders">) {
  const auth = await requireAuth();
  const sp = await searchParams;
  const flash = flashFrom(sp);
  const locations = await getLocations(auth);
  const loc = typeof sp.loc === "string" ? sp.loc : undefined;
  const active = await getOrders(auth, { locationId: loc, active: true, limit: 100 });
  const recent = await getOrders(auth, { locationId: loc, limit: 25 });
  const done = recent.filter((r) => !["received", "preparing", "ready"].includes(r.order.status));

  return (
    <>
      <PageHeader
        title="Orders & POS"
        subtitle="Online pickup orders appear here live."
        actions={
          locations.length > 1 && (
            <Form action="/dashboard/orders" data-search className="flex gap-2">
              <Select name="loc" defaultValue={loc ?? ""}>
                <option value="">All locations</option>
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </Select>
              <Button variant="secondary">Filter</Button>
            </Form>
          )
        }
      />
      <Flash {...flash} />
      <AutoRefresh />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <h2 className="font-semibold">Open orders ({active.length})</h2>
          {active.length === 0 && <Empty>No open orders right now.</Empty>}
          {active.map(({ order, location, customer, items }) => (
            <Card key={order.id}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-lg font-semibold">#{order.number}</span>
                    <StatusBadge status={order.status} />
                    <Badge tone={order.channel === "online" ? "blue" : "gray"}>{order.channel === "online" ? "Online pickup" : "In store"}</Badge>
                  </div>
                  <div className="mt-1 text-sm text-slate-600">
                    {order.pickupName ?? customer?.name ?? "Guest"} · {customer?.phone ?? customer?.email} · {location} ·{" "}
                    {order.createdAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-semibold">{formatMoney(order.totalCents, auth.org.currency)}</div>
                  <div className="text-xs text-slate-500">
                    {order.paymentStatus === "paid" ? <Badge tone="green">Paid online</Badge> : "Pay at pickup"}
                  </div>
                </div>
              </div>
              <ul className="mt-3 text-sm">
                {items.map((i) => (
                  <li key={i.id}>
                    {i.quantity} × {i.name}
                  </li>
                ))}
              </ul>
              {order.notes && <p className="mt-2 rounded bg-amber-50 p-2 text-sm text-amber-900">Note: {order.notes}</p>}
              {order.discountCents > 0 && (
                <p className="mt-2 text-sm text-emerald-700">Reward applied: −{formatMoney(order.discountCents, auth.org.currency)}</p>
              )}
              <div className="mt-3 flex gap-2">
                {NEXT[order.status] && (
                  <form action={updateOrderStatus}>
                    <input type="hidden" name="orderId" value={order.id} />
                    <input type="hidden" name="status" value={NEXT[order.status]!.status} />
                    <Button>{NEXT[order.status]!.label}</Button>
                  </form>
                )}
                <form action={updateOrderStatus}>
                  <input type="hidden" name="orderId" value={order.id} />
                  <input type="hidden" name="status" value="cancelled" />
                  <Button variant="danger">Cancel</Button>
                </form>
              </div>
            </Card>
          ))}

          <h2 className="pt-4 font-semibold">Recently finished</h2>
          {done.length === 0 ? (
            <Empty>Nothing yet.</Empty>
          ) : (
            <Card>
              <ul className="divide-y divide-slate-100 text-sm">
                {done.map(({ order, location, customer }) => (
                  <li key={order.id} className="flex justify-between py-2">
                    <span>
                      #{order.number} {customer?.name ?? order.pickupName ?? "Guest"} <span className="text-slate-400">· {location}</span>
                    </span>
                    <span className="flex items-center gap-2">
                      <StatusBadge status={order.status} /> {formatMoney(order.totalCents, auth.org.currency)}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>

        {canAddAtDesk(auth) ? (
          <Card title="In-store sale" className="h-fit">
            <form action={inStoreSale} className="space-y-3">
              <Field label="Location">
                <Select name="locationId" defaultValue={loc ?? locations[0]?.id}>
                  {locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={`Sale amount (${currencySymbol(auth.org.currency)})`}>
                <Input name="amount" inputMode="decimal" required placeholder="12.50" />
              </Field>
              <Field label="Receipt number">
                <Input name="receiptNo" required={auth.org.requireSaleProof} autoComplete="off" />
              </Field>
              <Field label="Customer phone">
                <Input name="phone" type="tel" placeholder="(604) 555-0123" />
              </Field>
              <Field label="or email">
                <Input name="email" type="email" />
              </Field>
              <Field label="Name (new customers)">
                <Input name="name" />
              </Field>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="optIn" /> Customer agreed to receive offers
              </label>
              <Button className="w-full">Add points</Button>
              <p className="text-xs text-slate-500">
                Earns {auth.org.pointsPerDollar} points per {currencySymbol(auth.org.currency)}1. Redeem rewards from the customer&apos;s profile.
              </p>
            </form>
          </Card>
        ) : (
          <Card title="In-store sale" className="h-fit">
            <p className="text-sm text-slate-600">
              Add counter sales in the scanner, with the receipt.{" "}
              <Link href="/scanner" className="font-medium text-brand-600 hover:underline">
                Open scanner
              </Link>
            </p>
          </Card>
        )}
      </div>
    </>
  );
}
