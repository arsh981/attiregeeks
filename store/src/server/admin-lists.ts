import "server-only";
import { and, asc, desc, eq, gte, inArray, like, lt, or, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";
import { adminTimeZone } from "./admin-stats";

export const ORDER_TABS = {
  all: "All paid",
  ship: "To ship by hand",
  attention: "Printful problems",
  transit: "In production",
  shipped: "Shipped",
  refunded: "Refunded",
} as const;
export type OrderTab = keyof typeof ORDER_TABS;

export type OrderFilters = { tab: OrderTab; q?: string; from?: string; to?: string };

const one = (v: unknown) => (typeof v === "string" ? v : Array.isArray(v) && typeof v[0] === "string" ? v[0] : undefined);
const isDay = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);

/** Reads the Orders page filters from the address bar. */
export function parseOrderFilters(params: Record<string, string | string[] | undefined>, fallback: OrderTab = "all"): OrderFilters {
  const tab = one(params.tab);
  return {
    tab: tab && tab in ORDER_TABS ? (tab as OrderTab) : fallback,
    q: one(params.q)?.trim().slice(0, 100) || undefined,
    from: isDay(one(params.from)),
    to: isDay(one(params.to)),
  };
}

/** Midnight at the start of a YYYY-MM-DD day in the admin time zone. */
export function startOfDay(day: string, timeZone = adminTimeZone()) {
  const guess = new Date(`${day}T00:00:00Z`);
  // How far the zone is from UTC at that moment (e.g. -8h for Vancouver in winter).
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(guess);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"));
  return new Date(guess.getTime() - (asUtc - guess.getTime()));
}

function addDay(day: string) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

async function orderNumbersWith(kind: "manual" | "printful" | null, statuses: (typeof schema.FULFILLMENT_STATUSES)[number][]) {
  const rows = await db
    .select({ n: schema.fulfillments.orderNumber })
    .from(schema.fulfillments)
    .where(and(kind ? eq(schema.fulfillments.kind, kind) : undefined, inArray(schema.fulfillments.status, statuses)));
  return [...new Set(rows.map((r) => r.n))];
}

/** Orders matching the filters, with their fulfilments, newest first (oldest first for "to ship"). */
export async function searchOrders(f: OrderFilters, limit = 200) {
  const where: (SQL | undefined)[] = [inArray(schema.orders.paymentStatus, f.tab === "refunded" ? ["refunded"] : f.tab === "all" ? ["paid", "refunded"] : ["paid"])];
  let numbers: number[] | null = null;
  if (f.tab === "ship") numbers = await orderNumbersWith("manual", ["pending"]);
  if (f.tab === "attention") numbers = await orderNumbersWith("printful", ["failed", "on_hold"]);
  if (f.tab === "transit") numbers = await orderNumbersWith(null, ["pending", "submitted"]);
  if (f.tab === "shipped") {
    // Every part of the order has shipped (or was canceled).
    const open = new Set(await orderNumbersWith(null, ["pending", "submitted", "on_hold", "failed"]));
    numbers = (await orderNumbersWith(null, ["shipped"])).filter((n) => !open.has(n));
  }
  if (numbers) {
    if (!numbers.length) return { orders: [], fulfillments: [] };
    where.push(inArray(schema.orders.number, numbers));
  }
  if (f.q) {
    const q = f.q.replace(/^#/, "");
    const pattern = `%${q.toLowerCase()}%`;
    where.push(
      or(
        /^\d+$/.test(q) ? eq(schema.orders.number, Number(q)) : undefined,
        like(sql`lower(${schema.orders.email})`, pattern),
        like(sql`lower(${schema.orders.shippingAddress})`, pattern),
      ),
    );
  }
  if (f.from) where.push(gte(schema.orders.paidAt, startOfDay(f.from)));
  if (f.to) where.push(lt(schema.orders.paidAt, startOfDay(addDay(f.to))));

  const orders = await db
    .select()
    .from(schema.orders)
    .where(and(...where))
    .orderBy(f.tab === "ship" ? asc(schema.orders.number) : desc(schema.orders.number))
    .limit(limit);
  const fulfillments = orders.length
    ? await db.select().from(schema.fulfillments).where(inArray(schema.fulfillments.orderNumber, orders.map((o) => o.number)))
    : [];
  return { orders, fulfillments };
}

/** How many orders sit in each tab that needs action, for the little counters. */
export async function orderTabCounts() {
  const paid = async (numbers: number[]) => {
    if (!numbers.length) return 0;
    const rows = await db
      .select({ n: schema.orders.number })
      .from(schema.orders)
      .where(and(eq(schema.orders.paymentStatus, "paid"), inArray(schema.orders.number, numbers)));
    return rows.length;
  };
  const [ship, attention] = await Promise.all([
    orderNumbersWith("manual", ["pending"]).then(paid),
    orderNumbersWith("printful", ["failed", "on_hold"]).then(paid),
  ]);
  return { ship, attention } as Partial<Record<OrderTab, number>>;
}

/** Products for the admin list with price range, sizes/colours count and photo. */
export async function productsForAdmin(f: { q?: string; show?: "all" | "shown" | "hidden" }) {
  const where: (SQL | undefined)[] = [];
  if (f.q) where.push(like(sql`lower(${schema.products.title})`, `%${f.q.toLowerCase()}%`));
  if (f.show === "shown") where.push(eq(schema.products.visible, true));
  if (f.show === "hidden") where.push(eq(schema.products.visible, false));
  const products = await db
    .select()
    .from(schema.products)
    .where(where.length ? and(...where) : undefined)
    .orderBy(asc(schema.products.sortOrder), asc(schema.products.title));
  const stats = products.length
    ? await db
        .select({
          productId: schema.variants.productId,
          variants: sql<number>`count(*)`,
          minCents: sql<number>`min(${schema.variants.priceCents})`,
          maxCents: sql<number>`max(${schema.variants.priceCents})`,
        })
        .from(schema.variants)
        .groupBy(schema.variants.productId)
    : [];
  const byId = new Map(stats.map((s) => [s.productId, s]));
  return products.map((p) => {
    const s = byId.get(p.id);
    return { ...p, variantCount: Number(s?.variants ?? 0), minCents: s ? Number(s.minCents) : null, maxCents: s ? Number(s.maxCents) : null };
  });
}

/** Customer accounts plus everyone who ordered as a guest, with order count and amount spent. */
export async function customersForAdmin(q?: string) {
  const accounts = await db.select().from(schema.customers).orderBy(desc(schema.customers.createdAt));
  const spend = await db
    .select({
      email: sql<string>`lower(${schema.orders.email})`,
      orders: sql<number>`count(*)`,
      spentCents: sql<number>`sum(${schema.orders.totalCents})`,
      lastOrder: sql<number>`max(${schema.orders.paidAt})`,
      name: sql<string | null>`max(json_extract(${schema.orders.shippingAddress}, '$.name'))`,
      country: sql<string | null>`max(${schema.orders.shippingCountry})`,
    })
    .from(schema.orders)
    .where(and(eq(schema.orders.paymentStatus, "paid"), sql`${schema.orders.email} is not null`))
    .groupBy(sql`lower(${schema.orders.email})`);
  const byEmail = new Map(spend.map((s) => [s.email, s]));

  type Row = {
    email: string;
    name: string | null;
    account: "google" | "password" | "both" | null;
    marketing: boolean;
    joined: Date | null;
    orders: number;
    spentCents: number;
    lastOrder: Date | null;
    country: string | null;
  };
  const rows: Row[] = accounts.map((c) => {
    const s = byEmail.get(c.email);
    byEmail.delete(c.email);
    return {
      email: c.email,
      name: c.name ?? s?.name ?? null,
      account: c.googleSub && c.passwordHash ? "both" : c.googleSub ? "google" : "password",
      marketing: c.marketingOptIn,
      joined: c.createdAt,
      orders: Number(s?.orders ?? 0),
      spentCents: Number(s?.spentCents ?? 0),
      lastOrder: s?.lastOrder ? new Date(Number(s.lastOrder)) : null,
      country: s?.country ?? null,
    };
  });
  for (const s of byEmail.values()) {
    rows.push({ email: s.email, name: s.name, account: null, marketing: false, joined: null, orders: Number(s.orders), spentCents: Number(s.spentCents), lastOrder: s.lastOrder ? new Date(Number(s.lastOrder)) : null, country: s.country });
  }
  const needle = q?.toLowerCase();
  const filtered = needle ? rows.filter((r) => r.email.includes(needle) || r.name?.toLowerCase().includes(needle)) : rows;
  return filtered.sort((a, b) => b.spentCents - a.spentCents || (b.joined?.getTime() ?? 0) - (a.joined?.getTime() ?? 0));
}

/** One CSV cell, quoted, with spreadsheet formulas defused. */
export function csvCell(v: unknown) {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}
