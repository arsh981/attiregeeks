import "server-only";
import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db, schema, type Tx } from "@/db";
import { isAutoLink, linkText, locationLink, slugify } from "@/lib/loyalty";

/**
 * Customer links are /s/<business>/<location>, made from the two names. When a name changes
 * the link follows it, and the old one keeps working: it's on printed QR codes. Old links stay
 * in org_old_links / location_old_links and are never given to another business.
 */

// /s/<business>/join and /s/<business>/order are pages of their own.
const RESERVED = ["join", "order"];

/** The business a link belongs to, by its current or an old link name. Null once it's deleted. */
export async function findOrg(slug: string) {
  const live = isNull(schema.organizations.deletedAt);
  const [org] = await db.select().from(schema.organizations).where(and(eq(schema.organizations.slug, slug), live));
  if (org) return org;
  const [old] = await db
    .select({ org: schema.organizations })
    .from(schema.orgOldLinks)
    .innerJoin(schema.organizations, eq(schema.organizations.id, schema.orgOldLinks.orgId))
    .where(and(eq(schema.orgOldLinks.slug, slug), live));
  return old?.org ?? null;
}

/** A business's location, by its current or an old link name. */
export async function findLocation(orgId: string, slug: string) {
  const [loc] = await db.select().from(schema.locations).where(and(eq(schema.locations.orgId, orgId), eq(schema.locations.slug, slug)));
  if (loc) return loc;
  const [old] = await db
    .select({ loc: schema.locations })
    .from(schema.locationOldLinks)
    .innerJoin(schema.locations, eq(schema.locations.id, schema.locationOldLinks.locationId))
    .where(and(eq(schema.locationOldLinks.orgId, orgId), eq(schema.locationOldLinks.slug, slug)));
  return old?.loc ?? null;
}

/**
 * Sends someone who opened an old link to the current one, keeping ?ref=, ?store= and the rest.
 * Not a permanent redirect: browsers remember those, and a business may go back to an old name.
 */
export function redirectToCurrent(path: string, params: Record<string, string | string[] | undefined>): never {
  const q = new URLSearchParams(Object.entries(params).flatMap(([k, v]) => (v === undefined ? [] : [v].flat().map((x) => [k, x]))));
  redirect(q.size ? `${path}?${q}` : path);
}

/** One link change at a time, so two businesses can't take the same name at once. */
const lock = (tx: Tx) => tx.execute(sql`select pg_advisory_xact_lock(81726355)`);

async function orgLinkTaken(tx: Tx, slug: string, orgId?: string) {
  const [hit] = await tx
    .select({ id: schema.organizations.id })
    .from(schema.organizations)
    .where(and(eq(schema.organizations.slug, slug), orgId ? ne(schema.organizations.id, orgId) : undefined));
  if (hit) return true;
  const [old] = await tx.select().from(schema.orgOldLinks).where(eq(schema.orgOldLinks.slug, slug));
  return !!old && (!orgId || old.orgId !== orgId);
}

async function locationLinkTaken(tx: Tx, orgId: string, slug: string, locationId?: string) {
  if (RESERVED.includes(slug)) return true;
  const [hit] = await tx
    .select({ id: schema.locations.id })
    .from(schema.locations)
    .where(and(eq(schema.locations.orgId, orgId), eq(schema.locations.slug, slug), locationId ? ne(schema.locations.id, locationId) : undefined));
  if (hit) return true;
  const [old] = await tx
    .select()
    .from(schema.locationOldLinks)
    .where(and(eq(schema.locationOldLinks.orgId, orgId), eq(schema.locationOldLinks.slug, slug)));
  return !!old && old.locationId !== locationId;
}

/** `base`, or base-2, base-3... when it's taken. */
async function firstFree(base: string, taken: (slug: string) => Promise<boolean>) {
  let slug = base;
  for (let i = 2; await taken(slug); i++) slug = `${base}-${i}`;
  return slug;
}

/** Link name for a new business. Call inside the transaction that creates it. */
export async function newOrgLink(tx: Tx, name: string) {
  await lock(tx);
  return firstFree(slugify(name), (s) => orgLinkTaken(tx, s));
}

/** Link name for a new location. Call inside the transaction that creates it. */
export async function newLocationLink(tx: Tx, org: { id: string; name: string }, name: string) {
  await lock(tx);
  return firstFree(locationLink(org.name, name), (s) => locationLinkTaken(tx, org.id, s));
}

/**
 * What a link becomes after a save. Something typed wins and must be free. Otherwise a link
 * made from the old name follows the new name, and one the owner chose stays as it is.
 */
async function nextLink(o: { current: string; typed: string | null; oldBase: string; newBase: string; taken: (slug: string) => Promise<boolean> }) {
  const typed = o.typed && linkText(o.typed);
  if (o.typed && !typed) throw new Error("Use letters or numbers in the link name");
  if (typed && typed !== o.current) {
    if (await o.taken(typed)) throw new Error(`The link name "${typed}" is already taken. Try another one`);
    return typed;
  }
  if (o.oldBase === o.newBase || !isAutoLink(o.current, o.oldBase)) return o.current;
  return firstFree(o.newBase, o.taken);
}

/** Saves a business's new name and link name. The old link keeps working. */
export async function renameOrg(tx: Tx, orgId: string, name: string, typedLink: string | null) {
  await lock(tx);
  const [org] = await tx.select().from(schema.organizations).where(eq(schema.organizations.id, orgId));
  const slug = await nextLink({
    current: org.slug,
    typed: typedLink,
    oldBase: slugify(org.name),
    newBase: slugify(name),
    taken: (s) => orgLinkTaken(tx, s, orgId),
  });
  if (slug !== org.slug) {
    await tx.delete(schema.orgOldLinks).where(eq(schema.orgOldLinks.slug, slug));
    await tx.insert(schema.orgOldLinks).values({ slug: org.slug, orgId });
  }
  await tx.update(schema.organizations).set({ name, slug }).where(eq(schema.organizations.id, orgId));
}

/** Saves a location's new name and link name. The old link keeps working. */
export async function renameLocation(tx: Tx, org: { id: string; name: string }, locationId: string, name: string, typedLink: string | null) {
  await lock(tx);
  const [loc] = await tx.select().from(schema.locations).where(and(eq(schema.locations.id, locationId), eq(schema.locations.orgId, org.id)));
  if (!loc) throw new Error("Location not found");
  const slug = await nextLink({
    current: loc.slug,
    typed: typedLink,
    oldBase: locationLink(org.name, loc.name),
    newBase: locationLink(org.name, name),
    taken: (s) => locationLinkTaken(tx, org.id, s, locationId),
  });
  if (slug !== loc.slug) {
    await tx.delete(schema.locationOldLinks).where(and(eq(schema.locationOldLinks.orgId, org.id), eq(schema.locationOldLinks.slug, slug)));
    await tx.insert(schema.locationOldLinks).values({ slug: loc.slug, orgId: org.id, locationId });
  }
  await tx.update(schema.locations).set({ name, slug }).where(eq(schema.locations.id, locationId));
}
