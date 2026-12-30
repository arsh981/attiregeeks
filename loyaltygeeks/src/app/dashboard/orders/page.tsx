import Form from "next/form";
import { requireAuth } from "@/lib/auth";
import { flashFrom } from "@/lib/forms";
import { currencySymbol, formatMoney } from "@/lib/loyalty";
import { after } from "next/server";
import { addressLine, COURIERS, type Courier } from "@/lib/delivery";
import { syncDeliveries } from "@/server/deliveries";
import { getLocations, getOrders } from "@/server/queries";
import { Badge, Button, Card, Empty, Field, Flash, Input, PageHeader, Select } from "@/components/ui";
import { deliveryStep, inStoreSale, sendToClover, updateOrderStatus } from "../actions";
import { StatusBadge } from "./status";
import { AutoRefresh } from "@/components/auto-refresh";

const NEXT: Record<string, { status: string; label: string } | undefined> = {
  received: { status: "preparing", label: "Start preparing" },
  preparing: { status: "ready", label: "Mark ready" },
  ready: { status: "completed", label: "Picked up" },
};

const DRIVER: Record<string, { label: string; tone: "gray" | "amber" | "blue" | "green" | "red" } | undefined> = {
  waiting: { label: "Driver is booked when you start preparing", tone: "gray" },
  booking: { label: "Booking a driver…", tone: "amber" },
  failed: { label: "No driver yet", tone: "red" },
  unsure: { label: "Driver not confirmed", tone: "red" },
  booked: { label: "Finding a driver", tone: "amber" },
  to_store: { label: "Driver on the way to you", tone: "blue" },
  picked_up: { label: "On the way to the customer", tone: "green" },
  delivered: { label: "Delivered", tone: "green" },
  returned: { label: "Coming back to you", tone: "red" },
  cancelled: { label: "Driver cancelled", tone: "red" },
};
type Delivery = NonNullable<Awaited<ReturnType<typeof getOrders>>[number]["delivery"]>;

function StepButton({ orderId, step, children, variant = "secondary" }: { orderId: string; step: string; children: string; variant?: "primary" | "secondary" }) {
  return (
    <form action={deliveryStep}>
      <input type="hidden" name="orderId" value={orderId} />
      <input type="hidden" name="step" value={step} />
      <Button variant={variant}>{children}</Button>
    </form>
  );
}

function DeliveryBox({ d, started, currency }: { d: Delivery; started: boolean; currency: string }) {
  const own = d.courier === "own";
  const info = own && d.status === "booked" ? { label: "Your own driver", tone: "blue" as const } : DRIVER[d.status];
  // "booking" is here too: if it hung, pressing again picks it up after 2 minutes.
  const canBook = started && ["waiting", "booking", "failed", "unsure", "cancelled", "returned"].includes(d.status);
  return (
    <div className="mt-3 space-y-2 rounded-xl bg-slate-50 p-3 text-sm ring-1 ring-slate-200/70">
      <div className="flex flex-wrap items-center gap-2">
        {info && <Badge tone={info.tone}>{info.label}</Badge>}
        {d.courier && !own && <span className="text-slate-500">{COURIERS[d.courier as Courier]}</span>}
        {d.costCents != null && <span className="text-slate-500">costs you {formatMoney(d.costCents, currency)}</span>}
        {d.trackingUrl && (
          <a href={d.trackingUrl} target="_blank" rel="noreferrer" className="font-medium text-brand-700">
            Track ↗
          </a>
        )}
      </div>
      <div>
        {addressLine(d.address)} · {d.contactPhone}
        {d.address.instructions && <span className="text-slate-500"> · {d.address.instructions}</span>}
      </div>
      {d.driverName && (
        <div className="text-slate-600">
          Driver: {d.driverName} {d.driverPhone}
        </div>
      )}
      {d.error && <p className="text-red-700">{d.error}</p>}
      {(canBook || (own && d.status === "booked")) && (
        <div className="flex flex-wrap gap-2">
          {canBook && (
            <>
              <StepButton orderId={d.orderId} step="book" variant="primary">
                {d.status === "waiting" ? "Book a driver" : "Try again"}
              </StepButton>
              <StepButton orderId={d.orderId} step="own">
                Use own driver
              </StepButton>
            </>
          )}
          {own && d.status === "booked" && (
            <StepButton orderId={d.orderId} step="left">
              Driver has left
            </StepButton>
          )}
        </div>
      )}
    </div>
  );
}

type Clover = Awaited<ReturnType<typeof getOrders>>[number]["clover"];

/** Whether the order is on the store's Clover, and a button when it isn't or didn't print. */
function CloverLine({ orderId, c }: { orderId: string; c: Clover }) {
  const info =
    c?.status === "sent"
      ? { label: c.printed ? "On Clover, sent to the printer" : "On Clover, not printed", tone: c.error ? ("amber" as const) : ("green" as const), button: "Print again" }
      : c?.status === "sending"
        ? { label: "Sending to Clover…", tone: "amber" as const, button: null }
        : c?.status === "unsure"
          ? { label: "Clover not confirmed", tone: "red" as const, button: "It isn't there, send again" }
          : { label: "Not on Clover", tone: "red" as const, button: "Send to Clover" };
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
      <Badge tone={info.tone}>{info.label}</Badge>
      {c?.error && <span className="text-red-700">{c.error}</span>}
      {/* A send that hung can be tried again after 2 minutes, so its button comes back with the next refresh. */}
      {(info.button || isStuck(c)) && (
        <form action={sendToClover}>
          <input type="hidden" name="orderId" value={orderId} />
          <Button variant="secondary">{info.button ?? "Send again"}</Button>
        </form>
      )}
    </div>
  );
}
const isStuck = (c: Clover) => c?.status === "sending" && c.updatedAt.getTime() < Date.now() - 120_000;

export default async function OrdersPage({ searchParams }: PageProps<"/dashboard/orders">) {
  const auth = await requireAuth();
  const sp = await searchParams;
  const flash = flashFrom(sp);
  const locations = await getLocations(auth);
  const loc = typeof sp.loc === "string" ? sp.loc : undefined;
  const active = await getOrders(auth, { locationId: loc, active: true, limit: 100 });
  // Ask couriers for news after answering; the page refreshes itself and shows it next time.
  after(() => syncDeliveries({ orgId: auth.org.id }));
  const recent = await getOrders(auth, { locationId: loc, limit: 25 });
  const done = recent.filter((r) => !["received", "preparing", "ready"].includes(r.order.status));

  return (
    <>
      <PageHeader
        title="Orders & POS"
        subtitle="Online orders appear here live. Use the in-store form to give points for counter sales."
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
          <h2 className="text-2xl">Open orders ({active.length})</h2>
          {active.length === 0 && <Empty>No open orders right now.</Empty>}
          {active.map(({ order, location, customer, items, delivery, clover, toClover }) => (
            <Card key={order.id}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-lg font-semibold">#{order.number}</span>
                    <StatusBadge status={order.status} />
                    <Badge tone={order.channel === "online" ? "blue" : "gray"}>{delivery ? "Delivery" : order.channel === "online" ? "Online pickup" : "In store"}</Badge>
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
                    {i.choices && <span className="text-slate-500"> ({i.choices})</span>}
                  </li>
                ))}
              </ul>
              {order.notes && <p className="mt-2 rounded bg-amber-50 p-2 text-sm text-amber-900">Note: {order.notes}</p>}
              {order.discountCents > 0 && (
                <p className="mt-2 text-sm text-emerald-700">Reward applied: −{formatMoney(order.discountCents, auth.org.currency)}</p>
              )}
              {delivery && <DeliveryBox d={delivery} started={order.status !== "received"} currency={auth.org.currency} />}
              {toClover && <CloverLine orderId={order.id} c={clover} />}
              <div className="mt-3 flex gap-2">
                {NEXT[order.status] && (
                  <form action={updateOrderStatus}>
                    <input type="hidden" name="orderId" value={order.id} />
                    <input type="hidden" name="status" value={NEXT[order.status]!.status} />
                    <Button>{delivery && order.status === "ready" ? "Delivered" : NEXT[order.status]!.label}</Button>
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

          <h2 className="pt-4 text-2xl">Recently finished</h2>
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
      </div>
    </>
  );
}
