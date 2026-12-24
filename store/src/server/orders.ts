import "server-only";
import { swatchFor } from "@/lib/storefront";
import { clearSavedCart } from "./reminders";
import type Stripe from "stripe";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Address } from "@/db/schema";
import { BRANDS } from "@/lib/brand";
import { cartDiscountCents } from "@/lib/discount";
import { formatMoney } from "@/lib/money";
import { appUrl, orderAlertEmails, ownerEmails } from "./config";
import { sendWhatsApp } from "./whatsapp";
import { sendEmail } from "./email";
import { buildPrintfulOrder, createPrintfulOrder, getPrintfulOrder, type PrintfulOrder } from "./printful";

type Order = typeof schema.orders.$inferSelect;
type Fulfillment = typeof schema.fulfillments.$inferSelect;

export const printfulExternalId = (orderNumber: number) => `AG-${orderNumber}`;

export function orderUrl(order: Pick<Order, "token">) {
  return appUrl(`/orders/${order.token}`);
}

/** Pull the shipping address out of a completed Checkout Session. */
export function addressFromSession(s: Stripe.Checkout.Session): Address | null {
  const ship = s.collected_information?.shipping_details;
  if (!ship?.address) return null;
  const a = ship.address;
  return {
    name: ship.name,
    line1: a.line1 ?? "",
    line2: a.line2,
    city: a.city ?? "",
    state: a.state,
    postalCode: a.postal_code ?? "",
    country: a.country ?? "",
    phone: s.customer_details?.phone ?? null,
  };
}

/**
 * Mark an order paid from its Checkout Session (idempotent: Stripe can send the
 * event more than once), create its fulfilments, then send the Printful part
 * to Printful and tell the team about the hand-ship part.
 */
export async function markOrderPaid(orderNumber: number, s: Stripe.Checkout.Session, printfulMethod: string | null) {
  // Order items never change after checkout, so read their kinds first.
  const kinds = await db
    .selectDistinct({ kind: schema.orderItems.fulfillment })
    .from(schema.orderItems)
    .where(eq(schema.orderItems.orderNumber, orderNumber));
  // One D1 batch (atomic): mark paid only if still unpaid, and create one
  // fulfilment per kind of item in the order.
  const [updated] = await db.batch([
    db
      .update(schema.orders)
      .set({
        paymentStatus: "paid",
        paidAt: new Date(),
        email: s.customer_details?.email ?? null,
        shippingAddress: addressFromSession(s),
        shippingCents: s.shipping_cost?.amount_total ?? 0,
        totalCents: s.amount_total ?? undefined,
        paidAmount: s.presentment_details?.presentment_amount ?? s.amount_total ?? null,
        paidCurrency: s.presentment_details?.presentment_currency ?? s.currency ?? null,
        shippingMethod: printfulMethod || null,
        stripePaymentIntentId: typeof s.payment_intent === "string" ? s.payment_intent : (s.payment_intent?.id ?? null),
      })
      .where(and(eq(schema.orders.number, orderNumber), inArray(schema.orders.paymentStatus, ["pending", "expired"])))
      .returning(),
    ...(kinds.length
      ? [db.insert(schema.fulfillments).values(kinds.map((k) => ({ orderNumber, kind: k.kind }))).onConflictDoNothing()]
      : []),
  ]);
  const paid = updated[0];
  if (!paid) return null; // already handled (Stripe sends events more than once)
  if (paid.customerId) await clearSavedCart(paid.customerId);
  await afterPaid(paid.number);
  return paid;
}

async function afterPaid(orderNumber: number) {
  const { order, items, fulfillments } = await loadOrder(orderNumber);
  for (const f of fulfillments) {
    if (f.kind === "printful") await submitToPrintful(f.id);
  }
  if (fulfillments.some((f) => f.kind === "manual")) await alertTeamToShip(order, items);
  if (order.email) {
    await sendEmail({
      to: order.email,
      brand: order.brand,
      subject: `Thanks for your order #${order.number}`,
      text: [
        `Thanks for shopping with ${BRANDS[order.brand].name}!`,
        "",
        ...items.map((i) => `${i.quantity} × ${i.productTitle}${variantSuffix(i.variantTitle)}`),
        "",
        ...(order.discountCents ? [`Discount (${order.discountCode}): −${formatMoney(order.discountCents, order.currency)}`] : []),
        `Total: ${formatMoney(order.totalCents, order.currency)}`,
        "",
        "We'll email you tracking as soon as it ships.",
        "",
        `View your order: ${orderUrl(order)}`,
      ].join("\n"),
    });
  }
}

const variantSuffix = (t: string) => (t && t !== "Default Title" ? ` (${t})` : "");

export async function loadOrder(orderNumber: number) {
  const [order] = await db.select().from(schema.orders).where(eq(schema.orders.number, orderNumber));
  if (!order) throw new Error("Order not found");
  const items = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderNumber, orderNumber));
  const fulfillments = await db.select().from(schema.fulfillments).where(eq(schema.fulfillments.orderNumber, orderNumber));
  return { order, items, fulfillments };
}

async function alertTeamToShip(order: Order, items: (typeof schema.orderItems.$inferSelect)[]) {
  const manual = items.filter((i) => i.fulfillment === "manual");
  const a = order.shippingAddress;
  const subject = `Ship order #${order.number} (${manual.map((i) => i.productTitle).join(", ")})`;
  const text = [
    `New order #${order.number} has items your team ships by hand:`,
    "",
    ...manual.map((i) => `${i.quantity} × ${i.productTitle}${variantSuffix(i.variantTitle)}`),
    "",
    "Ship to:",
    a ? [a.name, a.line1, a.line2, `${a.city} ${a.state ?? ""} ${a.postalCode}`, a.country, a.phone].filter(Boolean).join("\n") : "(no address)",
    order.email ?? "",
    "",
    `Mark it shipped here: ${appUrl(`/admin/orders/${order.number}`)}`,
  ].join("\n");
  // Email (ORDER_ALERT_EMAILS, else the owner's briefing address) and WhatsApp when it's free to send.
  const to = orderAlertEmails().length ? orderAlertEmails() : ownerEmails();
  if (to.length) await sendEmail({ to, subject, text });
  else console.warn(`Order #${order.number} needs shipping by hand but no alert email is set`);
  await sendWhatsApp(`*${subject}*\n\n${text}`).catch((e) => console.error("WhatsApp ship alert failed", e));
}

/** Map Printful's order status onto ours. */
export function statusFromPrintful(p: PrintfulOrder): { status: Fulfillment["status"]; shipment?: NonNullable<PrintfulOrder["shipments"]>[number] } {
  const shipment = p.shipments?.find((s) => s.tracking_number) ?? p.shipments?.[0];
  if ((p.status === "fulfilled" || p.status === "partial") && shipment) return { status: "shipped", shipment };
  if (p.status === "canceled") return { status: "canceled" };
  if (p.status === "onhold" || p.status === "failed") return { status: "on_hold" };
  return { status: "submitted" };
}

/**
 * Send the Printful part of a paid order to Printful. Safe to call again: if
 * Printful already has the order (same external id) it's linked, not duplicated.
 */
export async function submitToPrintful(fulfillmentId: string) {
  const [f] = await db.select().from(schema.fulfillments).where(eq(schema.fulfillments.id, fulfillmentId));
  if (!f || f.kind !== "printful" || !["pending", "failed"].includes(f.status)) return f;
  const { order, items } = await loadOrder(f.orderNumber);
  const externalId = printfulExternalId(order.number);
  try {
    let p = await getPrintfulOrder(externalId);
    if (!p) {
      if (!order.shippingAddress) throw new Error("The order has no shipping address");
      const pfItems = items.filter((i) => i.fulfillment === "printful");
      const variantIds = pfItems.map((i) => i.variantId).filter((v): v is string => !!v);
      const vs = variantIds.length ? await db.select().from(schema.variants).where(inArray(schema.variants.id, variantIds)) : [];
      const byId = new Map(vs.map((v) => [v.id, v]));
      const pfShipping = Math.max(0, order.shippingCents - order.manualShippingCents);
      p = await createPrintfulOrder(
        buildPrintfulOrder({
          externalId,
          shippingMethod: order.shippingMethod,
          address: order.shippingAddress,
          email: order.email,
          currency: order.currency,
          shippingCents: pfShipping,
          discountCents: cartDiscountCents(pfItems.map((i) => ({ priceCents: i.unitPriceCents, quantity: i.quantity })), order.discountPercent),
          items: pfItems.map((i) => {
            const v = i.variantId ? byId.get(i.variantId) : undefined;
            if (!v?.printfulVariantId) throw new Error(`${i.productTitle} (${i.variantTitle}) isn't linked to a Printful product`);
            return {
              externalId: i.id.replace(/-/g, "").slice(0, 32),
              variantId: v.printfulVariantId,
              quantity: i.quantity,
              files: v.printfulFiles,
              garmentColour: garmentColour(i.variantTitle),
              options: v.printfulOptions,
              name: `${i.productTitle}${variantSuffix(i.variantTitle)}`,
              retailPriceCents: i.unitPriceCents,
            };
          }),
        }),
      );
    }
    return await applyPrintfulOrder(f, order, p);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    const [updated] = await db
      .update(schema.fulfillments)
      .set({ status: "failed", error: message, updatedAt: new Date() })
      .where(eq(schema.fulfillments.id, f.id))
      .returning();
    const to = orderAlertEmails();
    if (to.length) {
      await sendEmail({
        to,
        subject: `Order #${order.number} didn't reach Printful`,
        text: `Printful said: ${message}\n\nFix it and press "Send to Printful again": ${appUrl(`/admin/orders/${order.number}`)}`,
      });
    }
    return updated;
  }
}

/** Save Printful's view of an order and email tracking to the customer the first time it ships. */
async function applyPrintfulOrder(f: Fulfillment, order: Order, p: PrintfulOrder) {
  const { status, shipment } = statusFromPrintful(p);
  const [updated] = await db
    .update(schema.fulfillments)
    .set({
      status,
      printfulOrderId: String(p.id),
      printfulStatus: p.status,
      error: status === "on_hold" ? `Printful status: ${p.status}. Check the order in Printful.` : null,
      ...(shipment && status === "shipped"
        ? {
            carrier: [shipment.carrier, shipment.service].filter(Boolean).join(" ") || null,
            trackingNumber: shipment.tracking_number ? String(shipment.tracking_number) : null,
            trackingUrl: shipment.tracking_url || null,
            shippedAt: shipment.shipped_at ? new Date(shipment.shipped_at * 1000) : new Date(),
          }
        : {}),
      updatedAt: new Date(),
    })
    .where(eq(schema.fulfillments.id, f.id))
    .returning();
  if (updated.status === "shipped") await notifyShipped(updated, order);
  return updated;
}

/** Re-read an order from Printful (after a webhook, or from the daily check). */
export async function refreshFromPrintful(externalId: string) {
  const m = /^AG-(\d+)$/.exec(externalId);
  if (!m) return null;
  const [row] = await db
    .select({ f: schema.fulfillments, o: schema.orders })
    .from(schema.fulfillments)
    .innerJoin(schema.orders, eq(schema.orders.number, schema.fulfillments.orderNumber))
    .where(and(eq(schema.orders.number, Number(m[1])), eq(schema.fulfillments.kind, "printful")));
  if (!row) return null;
  const p = await getPrintfulOrder(externalId);
  if (!p) return row.f;
  return applyPrintfulOrder(row.f, row.o, p);
}

/** The team shipped the hand-ship part. Saves tracking and emails the customer. */
export async function markManualShipped(fulfillmentId: string, input: { carrier?: string; trackingNumber?: string; trackingUrl?: string }) {
  const [f] = await db
    .update(schema.fulfillments)
    .set({
      status: "shipped",
      carrier: input.carrier?.trim() || null,
      trackingNumber: input.trackingNumber?.trim() || null,
      trackingUrl: input.trackingUrl?.trim() || null,
      shippedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(and(eq(schema.fulfillments.id, fulfillmentId), eq(schema.fulfillments.kind, "manual")))
    .returning();
  if (!f) throw new Error("Shipment not found");
  const [order] = await db.select().from(schema.orders).where(eq(schema.orders.number, f.orderNumber));
  await notifyShipped(f, order);
  return f;
}

async function notifyShipped(f: Fulfillment, order: Order) {
  if (f.customerNotifiedAt || !order.email) return;
  // Claim the notification first so two webhooks can't both send it.
  const [claimed] = await db
    .update(schema.fulfillments)
    .set({ customerNotifiedAt: new Date() })
    .where(and(eq(schema.fulfillments.id, f.id), isNull(schema.fulfillments.customerNotifiedAt)))
    .returning();
  if (!claimed) return;
  const items = await db
    .select()
    .from(schema.orderItems)
    .where(and(eq(schema.orderItems.orderNumber, order.number), eq(schema.orderItems.fulfillment, f.kind)));
  await sendEmail({
    to: order.email,
    brand: order.brand,
    subject: `Your order #${order.number} has shipped`,
    text: [
      "Good news, it's on the way:",
      "",
      ...items.map((i) => `${i.quantity} × ${i.productTitle}${variantSuffix(i.variantTitle)}`),
      "",
      f.carrier ? `Carrier: ${f.carrier}` : "",
      f.trackingNumber ? `Tracking number: ${f.trackingNumber}` : "",
      f.trackingUrl ? `Track it: ${f.trackingUrl}` : "",
      "",
      `View your order: ${orderUrl(order)}`,
      "",
      "Once it arrives, we'd love to hear what you think.",
      `Leave a review: ${orderUrl(order)}#review`,
    ]
      .filter((l, i, arr) => l !== "" || arr[i - 1] !== "")
      .join("\n"),
  });
}

/** Daily safety net: retry Printful sends that failed and pick up tracking we missed. */
export async function syncOpenPrintfulOrders() {
  const open = await db
    .select({ f: schema.fulfillments, o: schema.orders })
    .from(schema.fulfillments)
    .innerJoin(schema.orders, eq(schema.orders.number, schema.fulfillments.orderNumber))
    .where(and(eq(schema.fulfillments.kind, "printful"), inArray(schema.fulfillments.status, ["pending", "submitted", "on_hold"])));
  let checked = 0;
  for (const { f, o } of open) {
    try {
      if (f.status === "pending") await submitToPrintful(f.id);
      else await refreshFromPrintful(printfulExternalId(o.number));
      checked++;
    } catch (e) {
      console.error(`Printful sync failed for order #${o.number}`, e);
    }
  }
  return { checked, open: open.length };
}

/** The colour part of a variant title like "Purple / S" (the part with a known swatch, else the first). */
function garmentColour(variantTitle: string) {
  const parts = variantTitle.split(" / ").map((p) => p.trim()).filter(Boolean);
  return parts.find((p) => swatchFor(p)) ?? parts[0] ?? null;
}
