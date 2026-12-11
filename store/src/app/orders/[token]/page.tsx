import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { ClearCart } from "@/components/cart";
import { customerStatus, Tracking } from "@/components/status";
import { formatMoney } from "@/lib/money";

export const metadata = { title: "Your order", robots: { index: false } };

/** The customer's private order page (link in their emails). */
export default async function OrderPage({ params, searchParams }: PageProps<"/orders/[token]">) {
  const { token } = await params;
  const { paid } = await searchParams;
  const [order] = await db.select().from(schema.orders).where(eq(schema.orders.token, token));
  if (!order) notFound();
  const items = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderNumber, order.number));
  const fulfillments = await db.select().from(schema.fulfillments).where(eq(schema.fulfillments.orderNumber, order.number));
  const justPaid = paid === "1";

  return (
    <div className="mx-auto max-w-2xl px-4 py-12">
      {justPaid && <ClearCart />}
      <h1 className="text-3xl font-black">
        {order.paymentStatus === "paid" ? "Thank you!" : justPaid ? "Confirming your payment…" : `Order #${order.number}`}
      </h1>
      <p className="mt-2 text-neutral-600">
        {order.paymentStatus === "paid"
          ? `Order #${order.number} is confirmed. We've emailed a receipt${order.email ? ` to ${order.email}` : ""}.`
          : order.paymentStatus === "pending"
            ? justPaid
              ? "This usually takes a few seconds. Refresh the page in a moment."
              : "This order hasn't been paid."
            : order.paymentStatus === "refunded"
              ? "This order was refunded."
              : "This checkout expired and wasn't charged."}
      </p>

      {fulfillments.length > 0 && (
        <ul className="mt-8 space-y-3">
          {fulfillments.map((f) => (
            <li key={f.id} className="rounded-2xl bg-neutral-50 p-4">
              <div className="text-sm text-neutral-500">{fulfillments.length > 1 ? (f.kind === "manual" ? "Shipped by our team" : "Made to order") : "Status"}</div>
              <div className="font-semibold">{customerStatus(f)}</div>
              <Tracking f={f} />
            </li>
          ))}
        </ul>
      )}

      <ul className="mt-8 divide-y divide-black/5 border-y border-black/5">
        {items.map((i) => (
          <li key={i.id} className="flex items-center gap-4 py-4">
            <div className="h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-neutral-100">
              {/* eslint-disable-next-line @next/next/no-img-element -- CDN images */}
              {i.imageUrl && <img src={i.imageUrl} alt="" className="h-full w-full object-cover" />}
            </div>
            <div className="flex-1 text-sm">
              <div className="font-medium">{i.productTitle}</div>
              {i.variantTitle !== "Default Title" && <div className="text-neutral-500">{i.variantTitle}</div>}
            </div>
            <div className="text-sm">
              {i.quantity} × {formatMoney(i.unitPriceCents, order.currency)}
            </div>
          </li>
        ))}
      </ul>
      <dl className="mt-4 space-y-1 text-sm">
        <div className="flex justify-between">
          <dt>Shipping</dt>
          <dd>{formatMoney(order.shippingCents, order.currency)}</dd>
        </div>
        <div className="flex justify-between font-semibold">
          <dt>Total</dt>
          <dd>{formatMoney(order.totalCents, order.currency)}</dd>
        </div>
        {order.paidCurrency && order.paidAmount && order.paidCurrency !== order.currency && (
          <div className="flex justify-between text-neutral-500">
            <dt>You paid</dt>
            <dd>{formatMoney(order.paidAmount, order.paidCurrency)}</dd>
          </div>
        )}
      </dl>
    </div>
  );
}
