import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { formatMoney, nextRewardText, rewardOptions } from "@/lib/loyalty";
import { after } from "next/server";
import { addressLine, deliveryLabel } from "@/lib/delivery";
import { syncDeliveries } from "@/server/deliveries";
import { AutoRefresh } from "@/components/auto-refresh";
import { PendingButton } from "@/components/pending-button";
import { retryPayment } from "../../../actions";
import { getRewards } from "@/server/customers";
import { findOrg, redirectToCurrent } from "@/server/store-links";
import { cardPath } from "@/server/wallet";

const STEPS = ["received", "preparing", "ready", "completed"] as const;
const LABEL = { received: "Order received", preparing: "Being prepared", ready: "Ready for pickup", completed: "Picked up", cancelled: "Cancelled" };

export default async function OrderStatus({ params, searchParams }: PageProps<"/s/[org]/order/[id]">) {
  const { org: slug, id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const found = await findOrg(slug);
  if (!found) notFound();
  if (found.slug !== slug) redirectToCurrent(`/s/${found.slug}/order/${id}`, sp);
  const [row] = await db
    .select({ order: schema.orders, org: schema.organizations, loc: schema.locations, customer: schema.customers, delivery: schema.deliveries })
    .from(schema.orders)
    .innerJoin(schema.organizations, eq(schema.organizations.id, schema.orders.orgId))
    .innerJoin(schema.locations, eq(schema.locations.id, schema.orders.locationId))
    .leftJoin(schema.customers, eq(schema.customers.id, schema.orders.customerId))
    .leftJoin(schema.deliveries, eq(schema.deliveries.orderId, schema.orders.id))
    .where(and(eq(schema.orders.id, id), eq(schema.orders.orgId, found.id)));
  if (!row) notFound();
  const { order, org, loc, customer, delivery } = row;
  if (delivery) after(() => syncDeliveries({ orgId: org.id, orderId: order.id }));
  const items = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, order.id));
  const options = rewardOptions(org, await getRewards(org.id));
  // A driver can collect the food before anyone presses "Mark ready".
  const step = Math.max(STEPS.indexOf(order.status as (typeof STEPS)[number]), delivery?.status === "picked_up" ? 2 : 0);

  return (
    <div className="mx-auto max-w-lg p-6">
      <AutoRefresh seconds={20} />
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <p className="text-sm text-slate-500">
          {org.name} · {loc.name}
        </p>
        <h1 className="mt-1 text-2xl font-bold">Order #{order.number}</h1>
        <p className="mt-1 text-lg text-brand-700">
          {order.paymentStatus === "pending" && order.status !== "cancelled" ? "Waiting for payment" : delivery ? deliveryLabel(order.status, delivery.status) : LABEL[order.status]}
        </p>
        {order.paymentStatus === "pending" && order.status !== "cancelled" && (
          <form action={retryPayment} className="mt-3 rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
            <p>
              {sp.paid === "1"
                ? "Confirming your payment…"
                : sp.payment === "error"
                  ? "We couldn't open the payment page. Please try again."
                  : "Your order isn't paid yet. We'll hold it for 30 minutes."}
            </p>
            <input type="hidden" name="orderId" value={order.id} />
            <input type="hidden" name="orgSlug" value={org.slug} />
            {sp.paid !== "1" && <PendingButton className="mt-2 rounded-lg bg-brand-600 px-4 py-2 font-medium text-white">Pay now</PendingButton>}
          </form>
        )}
        {order.status !== "cancelled" && (
          <div className="mt-4 flex gap-1">
            {STEPS.map((s, i) => (
              <div key={s} className={`h-2 flex-1 rounded ${i <= step ? "bg-brand-600" : "bg-slate-200"}`} />
            ))}
          </div>
        )}
        {delivery && order.status !== "cancelled" && (
          <div className="mt-4 rounded-xl bg-slate-50 p-4 text-sm ring-1 ring-slate-200/70">
            <p className="text-slate-600">Delivering to {addressLine(delivery.address)}</p>
            {delivery.driverName && delivery.status !== "cancelled" && <p className="mt-1">Driver: {delivery.driverName}</p>}
            {delivery.trackingUrl && ["booked", "to_store", "picked_up"].includes(delivery.status) && (
              <a href={delivery.trackingUrl} target="_blank" rel="noreferrer" className="mt-2 inline-block font-semibold text-brand-700 underline">
                Track your driver
              </a>
            )}
          </div>
        )}
        <ul className="mt-6 space-y-1 text-sm">
          {items.map((i) => (
            <li key={i.id} className="flex justify-between">
              <span>
                {i.quantity} × {i.name}
                {i.choices && <span className="block text-xs text-slate-500">{i.choices}</span>}
              </span>
              <span>{formatMoney(i.unitPriceCents * i.quantity, org.currency)}</span>
            </li>
          ))}
          {order.discountCents > 0 && (
            <li className="flex justify-between text-emerald-700">
              <span>Reward</span>
              <span>−{formatMoney(order.discountCents, org.currency)}</span>
            </li>
          )}
          {[
            ["Delivery", order.deliveryFeeCents],
            ["Tax", order.taxCents],
            ["Driver tip", order.tipCents],
          ].map(
            ([label, amount]) =>
              Number(amount) > 0 && (
                <li key={label} className="flex justify-between text-slate-600">
                  <span>{label}</span>
                  <span>{formatMoney(Number(amount), org.currency)}</span>
                </li>
              ),
          )}
          <li className="flex justify-between border-t border-slate-100 pt-2 font-semibold">
            <span>
              Total{" "}
              {order.paymentStatus === "paid"
                ? "(paid)"
                : order.paymentStatus === "refunded"
                  ? "(refunded)"
                  : order.paymentMethod === "pay_at_pickup"
                    ? "(pay at pickup)"
                    : ""}
            </span>
            <span>{formatMoney(order.totalCents, org.currency)}</span>
          </li>
        </ul>
        {customer && order.paymentStatus !== "pending" && order.status !== "cancelled" && (
          <div className="mt-6 rounded-xl bg-brand-50 p-4 text-sm text-brand-900">
            <div className="font-semibold">+{order.pointsEarned} points earned</div>
            <div>
              Balance: {customer.pointsBalance.toLocaleString()} points. {nextRewardText(customer.pointsBalance, options)}
            </div>
            <Link href={cardPath(customer.id)} className="mt-2 inline-block font-semibold text-brand-700 underline">
              View your rewards card
            </Link>
          </div>
        )}
        {loc.address && !delivery && <p className="mt-6 text-sm text-slate-500">Pickup at {loc.address}</p>}
      </div>
      <Link href={`/s/${org.slug}/${loc.slug}`} className="mt-4 block text-center text-sm text-brand-600">
        Order something else
      </Link>
    </div>
  );
}
