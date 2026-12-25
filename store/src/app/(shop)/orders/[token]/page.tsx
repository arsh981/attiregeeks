import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { ClearCart } from "@/components/cart";
import { PurchaseEvent } from "@/components/purchase-event";
import { customerStatus, Tracking } from "@/components/status";
import { ReviewForm } from "@/components/review-form";
import { formatMoney } from "@/lib/money";
import { orderCanBeReviewed, reviewableProducts } from "@/server/reviews";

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
  const toReview = (await orderCanBeReviewed(order)) ? await reviewableProducts(order.number) : [];
  const firstName = order.shippingAddress?.name?.split(" ")[0] ?? "";

  return (
    <div className="mx-auto max-w-2xl px-4 py-12">
      {justPaid && <ClearCart />}
      {justPaid && order.paymentStatus === "paid" && <PurchaseEvent orderNumber={order.number} value={order.totalCents / 100} currency={order.currency.toUpperCase()} />}
      <h1 className="shop-heading text-3xl">
        {order.paymentStatus === "paid" ? "Thank you!" : justPaid ? "Confirming your payment…" : `Order #${order.number}`}
      </h1>
      <p className="mt-2 text-mute">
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
            <li key={f.id} className="shop-card p-4">
              <div className="text-sm text-mute">{fulfillments.length > 1 ? (f.kind === "manual" ? "Shipped by our team" : "Made to order") : "Status"}</div>
              <div className="font-semibold">{customerStatus(f)}</div>
              <Tracking f={f} />
            </li>
          ))}
        </ul>
      )}

      <ul className="mt-8 divide-y divide-line border-y border-line">
        {items.map((i) => (
          <li key={i.id} className="flex items-center gap-4 py-4">
            <div className="h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-tile">
              {/* eslint-disable-next-line @next/next/no-img-element -- CDN images */}
              {i.imageUrl && <img src={i.imageUrl} alt="" className="h-full w-full object-cover" />}
            </div>
            <div className="flex-1 text-sm">
              <div className="font-medium text-bark">{i.productTitle}</div>
              {i.variantTitle !== "Default Title" && <div className="text-mute">{i.variantTitle}</div>}
            </div>
            <div className="text-sm">
              {i.quantity} × {formatMoney(i.unitPriceCents, order.currency)}
            </div>
          </li>
        ))}
      </ul>
      <dl className="mt-4 space-y-1 text-sm">
        {order.discountCents > 0 && (
          <div className="flex justify-between">
            <dt>{order.discountPercent}% off</dt>
            <dd>−{formatMoney(order.discountCents, order.currency)}</dd>
          </div>
        )}
        <div className="flex justify-between">
          <dt>Shipping</dt>
          <dd>{formatMoney(order.shippingCents, order.currency)}</dd>
        </div>
        <div className="flex justify-between font-semibold text-bark">
          <dt>Total</dt>
          <dd>{formatMoney(order.totalCents, order.currency)}</dd>
        </div>
        {order.paidCurrency && order.paidAmount && order.paidCurrency !== order.currency && (
          <div className="flex justify-between text-mute">
            <dt>You paid</dt>
            <dd>{formatMoney(order.paidAmount, order.paidCurrency)}</dd>
          </div>
        )}
      </dl>

      {toReview.length > 0 && (
        <section id="review" className="mt-12">
          <h2 className="shop-heading text-2xl">Review your order</h2>
          <p className="mt-1 text-sm text-mute">Your review shows on the product page with a &ldquo;Verified buyer&rdquo; badge.</p>
          <ul className="mt-6 space-y-4">
            {toReview.map((p) => (
              <li key={p.handle} className="shop-card p-5">
                <div className="mb-3 font-semibold text-bark">{p.title}</div>
                {p.review ? (
                  <p className="text-sm text-mute">
                    You gave it {"★".repeat(p.review.rating)}. {p.review.published ? "Thanks for your review!" : "Thanks! It'll appear once we've checked it."}
                  </p>
                ) : (
                  <ReviewForm token={order.token} handle={p.handle} title={p.title} defaultName={firstName} />
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
