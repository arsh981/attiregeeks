import "server-only";
import { and, eq, gte, inArray, isNotNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { appUrl, ownerEmails, storeCurrency } from "./config";
import { sendEmail } from "./email";
import { formatMoney } from "@/lib/money";
import { stripe, stripeEnabled } from "./stripe";
import { sendSms, type SmsResult } from "./sms";
import { sendWhatsApp, type WhatsAppResult } from "./whatsapp";
import { summarize } from "./owner-ai";

/**
 * The owner's "assistants" for orders and fulfilment: a morning briefing and
 * hourly urgent alerts, by email and (when free) WhatsApp. Plain code; the
 * only AI is the optional two-line summary at the top of the briefing.
 */

const HOUR = 60 * 60 * 1000;
/** A hand-shipped (shilajit) order is late if it isn't marked shipped this long after payment. */
export const SHIP_BY_MS = 24 * HOUR;
/** A Printful order still "being made" after this long is worth a look. */
export const PRINTFUL_SLOW_MS = 7 * 24 * HOUR;

export type Dispute = { id: string; amount: number; currency: string; reason: string; dueBy: Date | null };

type OpenFulfillment = {
  id: string;
  orderNumber: number;
  kind: "printful" | "manual";
  status: string;
  error: string | null;
  paidAt: Date | null;
  email: string | null;
};

export type OwnerSnapshot = {
  now: Date;
  sales: { orders: number; totals: { currency: string; cents: number }[] };
  toShip: (OpenFulfillment & { items: string; late: boolean })[];
  printfulProblems: OpenFulfillment[];
  printfulSlow: OpenFulfillment[];
  printfulInProgress: number;
  disputes: Dispute[];
};

function shortDate(d: Date) {
  return d.toLocaleDateString("en-CA", { timeZone: process.env.OWNER_TIME_ZONE || "America/Vancouver", month: "short", day: "numeric" });
}

function orderLink(n: number) {
  return appUrl(`/admin/orders/${n}`);
}

function ago(from: Date | null, now: Date) {
  if (!from) return "";
  const h = Math.floor((now.getTime() - from.getTime()) / HOUR);
  return h < 48 ? `${h}h ago` : `${Math.floor(h / 24)} days ago`;
}

/** Stripe disputes that still need an answer. Empty without Stripe or on error. */
export async function openDisputes(): Promise<Dispute[]> {
  if (!stripeEnabled()) return [];
  try {
    const list = await stripe().disputes.list({ limit: 50 });
    return list.data
      .filter((d) => d.status === "needs_response" || d.status === "warning_needs_response")
      .map((d) => ({
        id: d.id,
        amount: d.amount,
        currency: d.currency,
        reason: d.reason,
        dueBy: d.evidence_details?.due_by ? new Date(d.evidence_details.due_by * 1000) : null,
      }));
  } catch (e) {
    console.error("Couldn't check Stripe disputes", e);
    return [];
  }
}

export async function ownerSnapshot(now = new Date()): Promise<OwnerSnapshot> {
  const since = new Date(now.getTime() - 24 * HOUR);
  const paid = await db
    .select({ currency: schema.orders.currency, total: schema.orders.totalCents })
    .from(schema.orders)
    .where(and(isNotNull(schema.orders.paidAt), gte(schema.orders.paidAt, since), inArray(schema.orders.paymentStatus, ["paid", "refunded"])));
  const totals = new Map<string, number>();
  for (const o of paid) totals.set(o.currency, (totals.get(o.currency) ?? 0) + o.total);

  const open = await db
    .select({
      id: schema.fulfillments.id,
      orderNumber: schema.fulfillments.orderNumber,
      kind: schema.fulfillments.kind,
      status: schema.fulfillments.status,
      error: schema.fulfillments.error,
      paidAt: schema.orders.paidAt,
      email: schema.orders.email,
    })
    .from(schema.fulfillments)
    .innerJoin(schema.orders, eq(schema.orders.number, schema.fulfillments.orderNumber))
    .where(and(eq(schema.orders.paymentStatus, "paid"), inArray(schema.fulfillments.status, ["pending", "submitted", "on_hold", "failed"])));

  const manual = open.filter((f) => f.kind === "manual" && f.status === "pending");
  const items = manual.length
    ? await db
        .select()
        .from(schema.orderItems)
        .where(and(inArray(schema.orderItems.orderNumber, manual.map((f) => f.orderNumber)), eq(schema.orderItems.fulfillment, "manual")))
    : [];
  const toShip = manual
    .map((f) => ({
      ...f,
      items: items
        .filter((i) => i.orderNumber === f.orderNumber)
        .map((i) => `${i.quantity}× ${i.productTitle}${i.variantTitle && i.variantTitle !== "Default Title" ? ` (${i.variantTitle})` : ""}`)
        .join(", "),
      late: !!f.paidAt && now.getTime() - f.paidAt.getTime() > SHIP_BY_MS,
    }))
    .sort((a, b) => (a.paidAt?.getTime() ?? 0) - (b.paidAt?.getTime() ?? 0));

  const printful = open.filter((f) => f.kind === "printful");
  return {
    now,
    sales: { orders: paid.length, totals: [...totals].map(([currency, cents]) => ({ currency, cents })) },
    toShip,
    printfulProblems: printful.filter((f) => f.status === "failed" || f.status === "on_hold"),
    printfulSlow: printful.filter((f) => f.status === "submitted" && !!f.paidAt && now.getTime() - f.paidAt.getTime() > PRINTFUL_SLOW_MS),
    printfulInProgress: printful.filter((f) => f.status === "submitted" || f.status === "pending").length,
    disputes: await openDisputes(),
  };
}

function problemLine(f: OpenFulfillment) {
  const what = f.status === "on_hold" ? "on hold at Printful" : "couldn't be sent to Printful";
  return `#${f.orderNumber} ${what}${f.error ? `: ${f.error}` : ""} → ${orderLink(f.orderNumber)}`;
}

function disputeLine(d: Dispute) {
  return `${formatMoney(d.amount, d.currency)} dispute (${d.reason.replace(/_/g, " ")})${d.dueBy ? `, answer by ${shortDate(d.dueBy)}` : ""} → https://dashboard.stripe.com/disputes/${d.id}`;
}

/** The briefing as plain text (also used for WhatsApp). */
export function briefingText(s: OwnerSnapshot, summary: string | null = null) {
  const lines: string[] = [];
  if (summary) lines.push(summary, "");
  const money = s.sales.totals.map((t) => formatMoney(t.cents, t.currency)).join(" + ") || formatMoney(0, storeCurrency());
  lines.push(`SALES (last 24 hours): ${s.sales.orders} order${s.sales.orders === 1 ? "" : "s"}, ${money}`, "");

  lines.push(`TO SHIP BY HAND: ${s.toShip.length || "nothing waiting"}`);
  for (const f of s.toShip) lines.push(`- #${f.orderNumber}: ${f.items || "items"}, paid ${ago(f.paidAt, s.now)}${f.late ? " (LATE)" : ""} → ${orderLink(f.orderNumber)}`);
  lines.push("");

  lines.push(`PRINTFUL: ${s.printfulInProgress} being made${s.printfulProblems.length ? `, ${s.printfulProblems.length} need${s.printfulProblems.length === 1 ? "s" : ""} attention` : ", no problems"}`);
  for (const f of s.printfulProblems) lines.push(`- ${problemLine(f)}`);
  for (const f of s.printfulSlow) lines.push(`- #${f.orderNumber} still being made, paid ${ago(f.paidAt, s.now)} → ${orderLink(f.orderNumber)}`);
  lines.push("");

  lines.push(`PAYMENT DISPUTES: ${s.disputes.length || "none"}`);
  for (const d of s.disputes) lines.push(`- ${disputeLine(d)}`);
  lines.push("", `Admin: ${appUrl("/admin")}`);
  return lines.join("\n");
}

/** Facts for the AI summary: counts only, no customer details. */
function factsForAi(s: OwnerSnapshot) {
  return [
    `Paid orders in the last 24 hours: ${s.sales.orders}.`,
    `Hand-shipped orders waiting: ${s.toShip.length}, of which late (over 24h): ${s.toShip.filter((f) => f.late).length}.`,
    `Printful orders being made: ${s.printfulInProgress}. Printful orders with problems: ${s.printfulProblems.length}. Printful orders slow (over 7 days): ${s.printfulSlow.length}.`,
    `Open payment disputes: ${s.disputes.length}.`,
  ].join("\n");
}

export type Delivery = { email: boolean; whatsapp: WhatsAppResult; sms?: SmsResult };

async function deliver(subject: string, text: string, now: Date, sms = false): Promise<Delivery> {
  const to = ownerEmails();
  const email = to.length ? await sendEmail({ to, subject, text }) : false;
  const whatsapp = await sendWhatsApp(`*${subject}*\n\n${text}`, now);
  if (!sms) return { email, whatsapp };
  return { email, whatsapp, sms: await sendSms(`${subject}\n${text}`).catch(() => "failed" as const) };
}

export async function sendMorningBriefing(now = new Date()) {
  const s = await ownerSnapshot(now);
  const summary = await summarize(factsForAi(s));
  const urgent = s.toShip.some((f) => f.late) || s.printfulProblems.length > 0 || s.disputes.length > 0;
  const subject = `${urgent ? "⚠️ " : ""}AttireGeeks morning briefing, ${shortDate(now)}`;
  return deliver(subject, briefingText(s, summary), now);
}

/**
 * Hourly: anything urgent that hasn't been reported yet (Printful problem,
 * late hand-shipped order, new dispute). Each is sent once.
 */
export async function sendUrgentAlerts(now = new Date()) {
  const s = await ownerSnapshot(now);
  const items = [
    ...s.printfulProblems.map((f) => ({ key: `printful:${f.id}:${f.status}`, line: problemLine(f) })),
    ...s.toShip.filter((f) => f.late).map((f) => ({ key: `late:${f.id}`, line: `#${f.orderNumber} (${f.items || "items"}) paid ${ago(f.paidAt, now)} and not shipped yet → ${orderLink(f.orderNumber)}` })),
    ...s.disputes.map((d) => ({ key: `dispute:${d.id}`, line: disputeLine(d) })),
  ];
  if (!items.length) return { alerts: 0 };
  const seen = await db.select({ key: schema.notices.key }).from(schema.notices).where(inArray(schema.notices.key, items.map((i) => i.key)));
  const fresh = items.filter((i) => !seen.some((x) => x.key === i.key));
  if (!fresh.length) return { alerts: 0 };
  const subject = `⚠️ AttireGeeks: ${fresh.length} thing${fresh.length === 1 ? "" : "s"} need${fresh.length === 1 ? "s" : ""} you`;
  const delivered = await deliver(subject, fresh.map((i) => `- ${i.line}`).join("\n") + `\n\nAdmin: ${appUrl("/admin")}`, now, true);
  // Only remember them once they reached the owner, so a failed send retries next hour.
  if (delivered.email || delivered.whatsapp === "sent" || delivered.sms === "sent") {
    await db.insert(schema.notices).values(fresh.map((i) => ({ key: i.key, at: now }))).onConflictDoNothing();
  }
  return { alerts: fresh.length, ...delivered };
}

