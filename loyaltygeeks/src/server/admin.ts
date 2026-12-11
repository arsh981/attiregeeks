import "server-only";
import { desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";

/** Platform-wide totals for the super admin. */
export async function getPlatformStats() {
  const [row] = await db
    .select({
      stores: sql<number>`(select count(*) from organizations)::int`,
      newStores: sql<number>`(select count(*) from organizations where created_at >= now() - interval '7 days')::int`,
      locations: sql<number>`(select count(*) from locations)::int`,
      customers: sql<number>`(select count(*) from customers)::int`,
      orders: sql<number>`(select count(*) from orders where status <> 'cancelled')::int`,
      ordersWeek: sql<number>`(select count(*) from orders where status <> 'cancelled' and created_at >= now() - interval '7 days')::int`,
      salesCents: sql<number>`(select coalesce(sum(total_cents),0) from orders where status <> 'cancelled')::bigint::float8`,
    })
    .from(sql`(select 1) as one`);
  return row;
}

/** Every business on the platform with its owner and headline numbers. */
export async function listStores(q?: string) {
  const o = schema.organizations;
  const search = q?.trim() ? `%${q.trim().toLowerCase()}%` : null;
  const ownerEmail = sql<string | null>`(select u.email from memberships m join users u on u.id = m.user_id where m.org_id = organizations.id and m.role = 'owner' order by m.created_at limit 1)`;
  return db
    .select({
      id: o.id,
      name: o.name,
      slug: o.slug,
      currency: o.currency,
      createdAt: o.createdAt,
      ownerName: sql<string | null>`(select u.name from memberships m join users u on u.id = m.user_id where m.org_id = organizations.id and m.role = 'owner' order by m.created_at limit 1)`,
      ownerEmail,
      locations: sql<number>`(select count(*) from locations l where l.org_id = organizations.id)::int`,
      customers: sql<number>`(select count(*) from customers c where c.org_id = organizations.id)::int`,
      orders: sql<number>`(select count(*) from orders x where x.org_id = organizations.id and x.status <> 'cancelled')::int`,
      salesCents: sql<number>`(select coalesce(sum(x.total_cents),0) from orders x where x.org_id = organizations.id and x.status <> 'cancelled')::bigint::float8`,
      lastOrderAt: sql<Date | null>`(select max(x.created_at) from orders x where x.org_id = organizations.id)`,
    })
    .from(o)
    .where(
      search
        ? sql`lower(${o.name}) like ${search} or lower(${o.slug}) like ${search} or lower(coalesce(${ownerEmail}, '')) like ${search}`
        : undefined,
    )
    .orderBy(desc(o.createdAt));
}

export async function getStore(id: string) {
  const [org] = await db
    .select()
    .from(schema.organizations)
    .where(sql`${schema.organizations.id}::text = ${id}`)
    .limit(1);
  return org ?? null;
}

export async function deleteStore(id: string) {
  // Locations, customers, orders, menu, etc. are removed by ON DELETE CASCADE.
  await db.delete(schema.organizations).where(eq(schema.organizations.id, id));
}
