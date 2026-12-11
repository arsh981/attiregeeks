import "server-only";
import type Stripe from "stripe";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { markOrderPaid } from "./orders";
import { remindExpiredCheckout } from "./reminders";
import { stripe } from "./stripe";

export async function handleStripeEvent(event: Stripe.Event) {
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const orderNumber = Number(event.data.object.metadata?.orderNumber);
      if (!orderNumber || event.data.object.payment_status !== "paid") return;
      // Re-fetch with the shipping rate so we know which Printful method was picked.
      const s = await stripe().checkout.sessions.retrieve(event.data.object.id, { expand: ["shipping_cost.shipping_rate"] });
      const rate = s.shipping_cost?.shipping_rate;
      const method = rate && typeof rate === "object" ? rate.metadata?.printfulMethod || null : null;
      await markOrderPaid(orderNumber, s, method);
      return;
    }
    case "checkout.session.expired":
    case "checkout.session.async_payment_failed": {
      const orderNumber = Number(event.data.object.metadata?.orderNumber);
      if (!orderNumber) return;
      await db
        .update(schema.orders)
        .set({ paymentStatus: "expired" })
        .where(and(eq(schema.orders.number, orderNumber), eq(schema.orders.paymentStatus, "pending")));
      if (event.type === "checkout.session.expired") {
        try {
          await remindExpiredCheckout(event.data.object);
        } catch (e) {
          console.error("Checkout reminder failed", e); // never fail the webhook over a reminder
        }
      }
      return;
    }
    case "charge.refunded": {
      const charge = event.data.object;
      const pi = typeof charge.payment_intent === "string" ? charge.payment_intent : charge.payment_intent?.id;
      if (!pi || !charge.refunded) return; // partial refunds keep the order "paid"
      await db.update(schema.orders).set({ paymentStatus: "refunded" }).where(eq(schema.orders.stripePaymentIntentId, pi));
      return;
    }
  }
}
