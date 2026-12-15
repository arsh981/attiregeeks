import "server-only";
import type Stripe from "stripe";
import { and, desc, eq, gt, gte, inArray, isNotNull, lte, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { SavedCartItem } from "@/db/schema";
import { formatMoney } from "@/lib/money";
import { appUrl, storeCurrency } from "./config";
import { sendEmail } from "./email";

/**
 * Reminder emails for shoppers who left without buying. They're promotional, so they only go to people who
 * said yes: Stripe's promotional-email consent at checkout, the box at sign-up or on the account page, or the
 * newsletter. Every reminder carries a one-click unsubscribe link, and each kind is sent at most once.
 */

const HOUR = 3_600_000;
/** Wait this long after a cart change or product view before reminding. */
export const REMINDER_DELAY_MS = 2 * HOUR;
/** Don't remind about carts or views older than this. */
const STALE_MS = 72 * HOUR;
/** At most one "still thinking it over?" email a week. */
const BROWSE_EVERY_MS = 7 * 24 * HOUR;

const norm = (email: string) => email.trim().toLowerCase();

function secret() {
  return process.env.REMINDER_SECRET || process.env.STRIPE_WEBHOOK_SECRET || process.env.CRON_SECRET || "dev-only-secret";
}

async function hmac(email: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret()), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(norm(email))));
  return Array.from(sig.slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function unsubscribeUrl(email: string) {
  return appUrl(`/unsubscribe?e=${encodeURIComponent(norm(email))}&t=${await hmac(email)}`);
}

/** Stops all reminders to an address (from the link in an email). False if the link was altered. */
export async function unsubscribe(email: string, token: string) {
  if (!email || token !== (await hmac(email))) return false;
  const e = norm(email);
  await db.insert(schema.emailOptOuts).values({ email: e }).onConflictDoNothing();
  await db.update(schema.customers).set({ marketingOptIn: false }).where(eq(schema.customers.email, e));
  return true;
}

async function optedOut(email: string) {
  return !!(await db.query.emailOptOuts.findFirst({ where: eq(schema.emailOptOuts.email, norm(email)) }));
}

async function isSubscriber(email: string) {
  return !!(await db.query.subscribers.findFirst({ where: eq(schema.subscribers.email, norm(email)) }));
}

async function paidSince(email: string, since: Date) {
  const o = await db.query.orders.findFirst({
    where: and(sql`lower(${schema.orders.email}) = ${norm(email)}`, inArray(schema.orders.paymentStatus, ["paid", "refunded"]), gte(schema.orders.createdAt, since)),
  });
  return !!o;
}

const itemLines = (items: { quantity: number; title: string; variantTitle?: string | null }[]) =>
  items.map((i) => `${i.quantity} × ${i.title}${i.variantTitle && i.variantTitle !== "Default Title" ? ` (${i.variantTitle})` : ""}`);

async function send(to: string, subject: string, lines: string[]) {
  const unsub = await unsubscribeUrl(to);
  return sendEmail({ to, subject, text: lines.join("\n"), unsubscribeUrl: unsub });
}

// ---- Left at checkout (Stripe) ----

/** checkout.session.expired: email the recovery link if the shopper agreed to promotional emails. */
export async function remindExpiredCheckout(session: Stripe.Checkout.Session) {
  const orderNumber = Number(session.metadata?.orderNumber);
  const recovery = session.after_expiration?.recovery?.url;
  if (!orderNumber || !recovery) return "no recovery link";
  const order = await db.query.orders.findFirst({ where: eq(schema.orders.number, orderNumber) });
  if (!order || order.reminderSentAt || order.paymentStatus === "paid") return "not needed";
  const email = session.customer_details?.email ?? order.email;
  if (!email) return "no email";
  const customer = order.customerId ? await db.query.customers.findFirst({ where: eq(schema.customers.id, order.customerId) }) : null;
  const agreed = session.metadata?.remindMe === "yes" || session.consent?.promotions === "opt_in" || !!customer?.marketingOptIn || (await isSubscriber(email));
  if (!agreed) return "no consent";
  if (await optedOut(email)) return "opted out";
  if (await paidSince(email, order.createdAt)) return "bought since";
  const items = await db.query.orderItems.findMany({ where: eq(schema.orderItems.orderNumber, order.number) });
  // Claim the reminder first so a retried webhook can't send it twice.
  const claimed = await db
    .update(schema.orders)
    .set({ reminderSentAt: new Date() })
    .where(and(eq(schema.orders.number, order.number), sql`${schema.orders.reminderSentAt} is null`))
    .returning();
  if (!claimed.length) return "already sent";
  await send(email, "You left something at checkout", [
    "Your picks are still waiting for you:",
    "",
    ...itemLines(items.map((i) => ({ quantity: i.quantity, title: i.productTitle, variantTitle: i.variantTitle }))),
    "",
    "Your checkout is saved, so it only takes a moment to finish.",
    "",
    `Finish checkout: ${recovery}`,
    "",
    "Questions about sizing or shipping? Just reply to this email.",
  ]);
  return "sent";
}

// ---- Signed-in customers: saved cart and recently viewed products ----

export async function saveCart(customerId: string, items: SavedCartItem[]) {
  const clean = items.slice(0, 50).map((i) => ({
    variantId: String(i.variantId).slice(0, 64),
    quantity: Math.max(1, Math.min(20, Math.floor(Number(i.quantity) || 1))),
    title: String(i.title).slice(0, 200),
    variantTitle: String(i.variantTitle ?? "").slice(0, 120),
    priceCents: Math.max(0, Math.floor(Number(i.priceCents) || 0)),
    imageUrl: typeof i.imageUrl === "string" && (i.imageUrl.startsWith("https://") || i.imageUrl.startsWith("/media/")) ? i.imageUrl.slice(0, 500) : null,
    handle: String(i.handle).slice(0, 200),
  }));
  await db
    .update(schema.customers)
    .set({ cart: clean.length ? clean : null, cartUpdatedAt: new Date() })
    .where(eq(schema.customers.id, customerId));
}

export async function recordProductView(customerId: string, productId: string) {
  await db
    .insert(schema.productViews)
    .values({ customerId, productId })
    .onConflictDoUpdate({ target: [schema.productViews.customerId, schema.productViews.productId], set: { viewedAt: new Date() } });
}

async function allowed(c: typeof schema.customers.$inferSelect) {
  return (c.marketingOptIn || (await isSubscriber(c.email))) && !(await optedOut(c.email));
}

/** Hourly: cart reminders, then "still thinking it over?" for viewed products. */
export async function sendReminders(now = new Date()) {
  const due = new Date(now.getTime() - REMINDER_DELAY_MS);
  const stale = new Date(now.getTime() - STALE_MS);
  let carts = 0;
  let browse = 0;

  const withCarts = await db.query.customers.findMany({
    where: and(isNotNull(schema.customers.cart), lte(schema.customers.cartUpdatedAt, due), gt(schema.customers.cartUpdatedAt, stale)),
    limit: 50,
  });
  for (const c of withCarts) {
    if (!c.cart?.length || (c.cartRemindedAt && c.cartUpdatedAt && c.cartRemindedAt >= c.cartUpdatedAt)) continue;
    if (!(await allowed(c)) || (await paidSince(c.email, c.cartUpdatedAt!))) continue;
    await db.update(schema.customers).set({ cartRemindedAt: now }).where(eq(schema.customers.id, c.id));
    const total = c.cart.reduce((s, i) => s + i.priceCents * i.quantity, 0);
    await send(c.email, "Your cart is waiting", [
      `Hi${c.name ? ` ${c.name}` : ""}, you left these in your cart:`,
      "",
      ...itemLines(c.cart),
      "",
      `Subtotal: ${formatMoney(total, storeCurrency())}`,
      "",
      "Everything is made to order just for you, and ships worldwide.",
      "",
      `Back to my cart: ${appUrl("/cart")}`,
    ]);
    carts++;
  }

  const viewers = await db
    .select({ customerId: schema.productViews.customerId })
    .from(schema.productViews)
    .where(and(lte(schema.productViews.viewedAt, due), gt(schema.productViews.viewedAt, stale)))
    .groupBy(schema.productViews.customerId)
    .limit(50);
  for (const { customerId } of viewers) {
    const c = await db.query.customers.findFirst({ where: eq(schema.customers.id, customerId) });
    if (!c || (c.browseRemindedAt && now.getTime() - c.browseRemindedAt.getTime() < BROWSE_EVERY_MS)) continue;
    if (c.cartRemindedAt && now.getTime() - c.cartRemindedAt.getTime() < 24 * HOUR) continue;
    if (c.cart?.length) continue; // the cart reminder covers them
    if (!(await allowed(c))) continue;
    const views = await db.query.productViews.findMany({
      where: and(eq(schema.productViews.customerId, c.id), gt(schema.productViews.viewedAt, stale)),
      orderBy: desc(schema.productViews.viewedAt),
      limit: 10,
    });
    const since = new Date(Math.min(...views.map((v) => v.viewedAt.getTime())));
    if (await paidSince(c.email, since)) continue;
    const products = views.length
      ? await db.query.products.findMany({ where: and(inArray(schema.products.id, views.map((v) => v.productId)), eq(schema.products.visible, true)) })
      : [];
    const picks = views.map((v) => products.find((p) => p.id === v.productId)).filter((p) => !!p).slice(0, 3);
    if (!picks.length) continue;
    await db.update(schema.customers).set({ browseRemindedAt: now }).where(eq(schema.customers.id, c.id));
    await send(c.email, "Still thinking it over?", [
      `Hi${c.name ? ` ${c.name}` : ""}, these caught your eye:`,
      "",
      ...picks.flatMap((p) => [`${p.title}: ${appUrl(`/products/${p.handle}`)}`]),
      "",
      "Not sure about the fit? Use Find my size on the product page, or just reply to this email.",
    ]);
    browse++;
  }
  return { carts, browse };
}

/** After a purchase the saved cart is done with. */
export async function clearSavedCart(customerId: string) {
  await db.update(schema.customers).set({ cart: null, cartUpdatedAt: new Date() }).where(and(eq(schema.customers.id, customerId), isNotNull(schema.customers.cart)));
}
