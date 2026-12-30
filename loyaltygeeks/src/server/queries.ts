import "server-only";
import { and, asc, desc, eq, getTableColumns, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { AuthContext } from "@/lib/auth";
import { findLocation } from "./store-links";
import { photoUrls } from "./menu-photos";
import { currentDay, salesByDay, sumSales } from "./daily-sales";

export async function getLocations(auth: AuthContext) {
  const where = auth.locationScope
    ? and(eq(schema.locations.orgId, auth.org.id), eq(schema.locations.id, auth.locationScope))
    : eq(schema.locations.orgId, auth.org.id);
  return db.select().from(schema.locations).where(where).orderBy(asc(schema.locations.createdAt));
}

/** The store a sign-up link belongs to (`?store=`). Null for the business-wide link or a store that's gone. */
export async function findStore(orgId: string, slug: unknown) {
  if (typeof slug !== "string" || !slug) return null;
  return findLocation(orgId, slug);
}

export async function getMenu(orgId: string, activeOnly = false) {
  const rows = await db
    .select({ ...getTableColumns(schema.menuItems), photoAt: schema.menuPhotos.updatedAt })
    .from(schema.menuItems)
    .leftJoin(schema.menuPhotos, eq(schema.menuPhotos.itemId, schema.menuItems.id))
    .where(activeOnly ? and(eq(schema.menuItems.orgId, orgId), eq(schema.menuItems.active, true)) : eq(schema.menuItems.orgId, orgId))
    .orderBy(asc(schema.menuItems.name));
  const items = rows.map(({ photoAt, ...i }) => ({ ...i, photo: photoAt && photoUrls(i.id, photoAt) }));
  const categories = await db
    .select()
    .from(schema.menuCategories)
    .where(eq(schema.menuCategories.orgId, orgId))
    .orderBy(asc(schema.menuCategories.sortOrder), asc(schema.menuCategories.name));
  return { items, categories };
}

/** The menu under its category headings, in the owner's order. Empty categories are left out. */
export function groupMenu<T extends { categoryId: string | null }>(items: T[], categories: { id: string; name: string }[], rest = "More") {
  return [
    ...categories.map((c) => ({ name: c.name, items: items.filter((i) => i.categoryId === c.id) })),
    { name: categories.length ? rest : "Menu", items: items.filter((i) => !i.categoryId) },
  ].filter((g) => g.items.length);
}

export async function getOverview(auth: AuthContext) {
  const orgId = auth.org.id;
  // Computed in SQL so the page doesn't read the clock during prerender.
  const weekAgo = sql`now() - interval '7 days'`;
  const monthAgo = sql`now() - interval '30 days'`;

  // The same numbers as the Daily sales page.
  const day = await currentDay(orgId, auth.locationScope);
  const today = sumSales(await salesByDay(orgId, day, day, auth.locationScope));

  const [cust] = await db
    .select({
      total: sql<number>`count(*)::int`,
      newThisWeek: sql<number>`count(*) filter (where ${schema.customers.createdAt} >= ${weekAgo})::int`,
      outstanding: sql<number>`coalesce(sum(${schema.customers.pointsBalance}),0)::int`,
      optedIn: sql<number>`count(*) filter (where ${schema.customers.marketingOptIn})::int`,
    })
    .from(schema.customers)
    .where(eq(schema.customers.orgId, orgId));

  const [rev] = await db
    .select({
      avg: sql<number | null>`round(avg(${schema.reviews.rating})::numeric, 1)::float`,
      n: sql<number>`count(*)::int`,
      needsReply: sql<number>`count(*) filter (where ${schema.reviews.status} <> 'replied')::int`,
    })
    .from(schema.reviews)
    .where(and(eq(schema.reviews.orgId, orgId), sql`${schema.reviews.createdAt} >= ${monthAgo}`));

  const byLocation = await db
    .select({
      id: schema.locations.id,
      name: schema.locations.name,
      orders: sql<number>`count(${schema.orders.id})::int`,
      revenue: sql<number>`coalesce(sum(${schema.orders.totalCents}),0)::int`,
      online: sql<number>`count(${schema.orders.id}) filter (where ${schema.orders.channel} = 'online')::int`,
    })
    .from(schema.locations)
    .leftJoin(
      schema.orders,
      and(
        eq(schema.orders.locationId, schema.locations.id),
        sql`${schema.orders.createdAt} >= ${weekAgo}`,
        sql`${schema.orders.status} <> 'cancelled'`,
      ),
    )
    .where(and(eq(schema.locations.orgId, orgId), auth.locationScope ? eq(schema.locations.id, auth.locationScope) : undefined))
    .groupBy(schema.locations.id)
    .orderBy(desc(sql`coalesce(sum(${schema.orders.totalCents}),0)`));

  return { today, cust, rev, byLocation };
}

export async function getOrders(auth: AuthContext, opts: { locationId?: string; active?: boolean; limit?: number } = {}) {
  const locationId = auth.locationScope ?? opts.locationId;
  const rows = await db
    .select({
      order: schema.orders,
      location: schema.locations.name,
      customer: schema.customers,
      delivery: schema.deliveries,
      clover: schema.cloverSentOrders,
      // Should this order be on Clover? (switched on, and Clover is connected)
      toClover: sql<boolean>`(${schema.locations.ordersToClover} and ${schema.orders.channel} = 'online' and exists (select 1 from ${schema.cloverConnections} where ${schema.cloverConnections.locationId} = ${schema.locations.id}))`,
    })
    .from(schema.orders)
    .innerJoin(schema.locations, eq(schema.locations.id, schema.orders.locationId))
    .leftJoin(schema.customers, eq(schema.customers.id, schema.orders.customerId))
    .leftJoin(schema.deliveries, eq(schema.deliveries.orderId, schema.orders.id))
    .leftJoin(schema.cloverSentOrders, eq(schema.cloverSentOrders.orderId, schema.orders.id))
    .where(
      and(
        eq(schema.orders.orgId, auth.org.id),
        locationId ? eq(schema.orders.locationId, locationId) : undefined,
        opts.active ? sql`${schema.orders.status} in ('received','preparing','ready')` : undefined,
        // Card orders show up once they're paid.
        sql`${schema.orders.paymentStatus} <> 'pending'`,
      ),
    )
    .orderBy(desc(schema.orders.createdAt))
    .limit(opts.limit ?? 50);
  const ids = rows.map((r) => r.order.id);
  const items = ids.length
    ? await db.select().from(schema.orderItems).where(sql`${schema.orderItems.orderId} in ${ids}`)
    : [];
  return rows.map((r) => ({ ...r, items: items.filter((i) => i.orderId === r.order.id) }));
}

/**
 * Online orders nobody has started yet, newest first: what the order alert rings for. Card orders
 * count once they're paid. After 12 hours an untouched order stops ringing.
 */
export async function getWaitingOrders(auth: AuthContext, locationId?: string | null) {
  const O = schema.orders;
  const at = auth.locationScope ?? locationId;
  return db
    .select({
      id: O.id,
      number: O.number,
      location: schema.locations.name,
      totalCents: O.totalCents,
      fulfillment: O.fulfillment,
    })
    .from(O)
    .innerJoin(schema.locations, eq(schema.locations.id, O.locationId))
    .where(
      and(
        eq(O.orgId, auth.org.id),
        at ? eq(O.locationId, at) : undefined,
        eq(O.channel, "online"),
        eq(O.status, "received"),
        sql`${O.paymentStatus} <> 'pending'`,
        sql`${O.createdAt} > now() - interval '12 hours'`,
      ),
    )
    .orderBy(desc(O.createdAt))
    .limit(50);
}
