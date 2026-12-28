import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { ClearCart } from "@/components/cart";
import { PurchaseEvent } from "@/components/purchase-event";
import { RailGarment } from "@/components/rail-garment";
import { customerStatus, Steps, Tracking } from "@/components/status";
import { ReviewForm } from "@/components/review-form";
import { CARE_TIP, deliveryDays, firstName, HELP_EMAIL, MOTTO, SIGNED_AS, SIGNED_BY, withName } from "@/lib/after-order";
import { formatMoney } from "@/lib/money";
import { SOCIALS } from "@/lib/storefront";
import { CHANNEL_LABEL } from "@/lib/whatsapp-channel";
import { getTheme } from "@/server/theme";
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
  const { whatsapp } = await getTheme();
  const justPaid = paid === "1";
  const toReview = (await orderCanBeReviewed(order)) ? await reviewableProducts(order.number) : [];
  const name = firstName(order.shippingAddress?.name);
  const paidUp = order.paymentStatus === "paid";
  const active = fulfillments.filter((f) => f.status !== "canceled");
  const allShipped = active.length > 0 && active.every((f) => f.status === "shipped");
  const clothes = items.some((i) => i.fulfillment === "printful");
  const making = active.some((f) => f.kind === "printful" && f.status !== "shipped");
  // One of each piece, for the rail.
  const onRail = [...new Map(items.filter((i) => i.fulfillment === "printful" && i.imageUrl).map((i) => [i.imageUrl!, i])).values()].slice(0, 3);
  const place = order.shippingAddress ? [order.shippingAddress.city, order.shippingAddress.state || order.shippingAddress.country].filter(Boolean).join(", ") : "";

  return (
    <div className="mx-auto max-w-2xl px-4 py-12">
      {justPaid && <ClearCart />}
      {justPaid && order.paymentStatus === "paid" && <PurchaseEvent orderNumber={order.number} value={order.totalCents / 100} currency={order.currency.toUpperCase()} />}
      {paidUp && onRail.length > 0 && (
        <div className="hero-rail order-rail mb-10" aria-hidden="true">
          <ul>
            {onRail.map((i) => (
              <li key={i.id}>
                <RailGarment photo={i.imageUrl!} />
              </li>
            ))}
          </ul>
        </div>
      )}
      <h1 className="shop-heading text-4xl md:text-5xl">
        {paidUp ? withName(allShipped ? "It's on its way" : "Thank you", name) : justPaid ? "Confirming your payment…" : `Order #${order.number}`}
      </h1>
      <p className="mt-3 text-mute">
        {paidUp
          ? `Order #${order.number} is confirmed. We've emailed a receipt${order.email ? ` to ${order.email}` : ""}.`
          : order.paymentStatus === "pending"
            ? justPaid
              ? "This usually takes a few seconds. Refresh the page in a moment."
              : "This order hasn't been paid."
            : order.paymentStatus === "refunded"
              ? "This order was refunded."
              : "This checkout expired and wasn't charged."}
      </p>

      {paidUp && making && (
        <p className="mt-3 max-w-prose">
          We&apos;re making it just for you. Each piece is printed or embroidered after you order it, which usually takes a few business days. Delivery
          {place ? ` to ${place}` : ""} is then usually {deliveryDays(order.shippingCountry)} business days.
        </p>
      )}

      {fulfillments.length > 0 && (
        <ul className="mt-8 space-y-3">
          {fulfillments.map((f) => (
            <li key={f.id} className="shop-card p-5">
              <div className="text-sm text-mute">{fulfillments.length > 1 ? (f.kind === "manual" ? "Shipped by our team" : "Made to order") : "Where it is"}</div>
              {/* The steps say the rest, unless something is up. */}
              {["on_hold", "failed", "canceled"].includes(f.status) && <div className="font-semibold">{customerStatus(f)}</div>}
              {order.paymentStatus !== "refunded" && <Steps f={f} />}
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

      {paidUp && order.brand === "attire" && (
        <section className="mt-14 border-t border-line pt-10">
          <p className="shop-heading text-2xl">{MOTTO}</p>
          <p className="mt-4 max-w-prose">
            AttireGeeks is small and independent, so every order means a lot. Thank you for being part of the story, whatever season you&apos;re in.
          </p>
          <p className="mt-4 text-sm text-mute">
            With gratitude,
            <br />
            <span className="text-bark">{SIGNED_BY}</span>
            <br />
            {SIGNED_AS}
          </p>
        </section>
      )}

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
                  <ReviewForm token={order.token} handle={p.handle} title={p.title} defaultName={name} />
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {paidUp && (
        <section className="mt-14 grid gap-8 border-t border-line pt-10 text-sm sm:grid-cols-2">
          {clothes && (
            <div>
              <h2 className="shop-heading text-xl">Before the first wash</h2>
              <p className="mt-2 text-mute">{CARE_TIP}</p>
            </div>
          )}
          <div>
            <h2 className="shop-heading text-xl">Something not right?</h2>
            <p className="mt-2 text-mute">
              Email{" "}
              <a href={`mailto:${HELP_EMAIL}?subject=${encodeURIComponent(`Order #${order.number}`)}`} className="text-bark underline">
                {HELP_EMAIL}
              </a>{" "}
              with your order number. Returns are open for 14 days after it arrives, see our{" "}
              <Link href="/pages/refund-policy" className="text-bark underline">
                refund policy
              </Link>
              .
            </p>
          </div>
          {order.brand === "attire" && (
            <p className="text-mute sm:col-span-2">
              Wearing it out? Tag us on{" "}
              <a href={SOCIALS.find((s) => s.label === "Instagram")!.href} target="_blank" rel="noreferrer" className="text-bark underline">
                Instagram
              </a>
              .
              {whatsapp.channel && (
                <>
                  {" "}
                  <a href={whatsapp.channel} target="_blank" rel="noreferrer" className="text-bark underline">
                    {CHANNEL_LABEL}
                  </a>
                  .
                </>
              )}
            </p>
          )}
        </section>
      )}
    </div>
  );
}
