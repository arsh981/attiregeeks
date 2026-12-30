import "server-only";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { hashPassword } from "@/lib/auth-hash";
import { memberNumberFrom, normalizeGiftCode } from "@/lib/scan";
import { accessSql } from "./platform";
import { isUuid } from "./wallet";

export type MyBusiness = {
  id: string;
  name: string;
  role: "owner" | "manager" | "staff";
  /** set when they only work at one location */
  location: string | null;
  /** false when its trial ended or it's paused */
  access: boolean;
};

/** Every business this login belongs to, first joined first. */
export async function listMyBusinesses(userId: string): Promise<MyBusiness[]> {
  return db
    .select({
      id: schema.organizations.id,
      name: schema.organizations.name,
      role: schema.memberships.role,
      location: schema.locations.name,
      access: accessSql.ok,
    })
    .from(schema.memberships)
    .innerJoin(schema.organizations, eq(schema.organizations.id, schema.memberships.orgId))
    .leftJoin(schema.locations, eq(schema.locations.id, schema.memberships.locationId))
    .where(and(eq(schema.memberships.userId, userId), isNull(schema.organizations.deletedAt)))
    .orderBy(asc(schema.memberships.createdAt), asc(schema.memberships.id));
}

/**
 * Adds someone to a business. A person who already has a login keeps it (name and password
 * stay as they are) and gets this business in their business menu. isNew says which happened.
 */
export async function addMember(input: {
  orgId: string;
  email: string;
  name: string;
  password: string;
  role: "owner" | "manager" | "staff";
  locationId: string | null;
}): Promise<{ isNew: boolean }> {
  const email = input.email.trim().toLowerCase();
  if (!email) throw new Error("Enter their email");
  if (input.locationId) {
    const [loc] = await db
      .select({ id: schema.locations.id })
      .from(schema.locations)
      .where(and(eq(schema.locations.id, input.locationId), eq(schema.locations.orgId, input.orgId)));
    if (!loc) throw new Error("Pick one of your locations");
  }
  return db.transaction(async (tx) => {
    let [user] = await tx.select().from(schema.users).where(eq(schema.users.email, email));
    const isNew = !user;
    if (!user) {
      if (input.password.length < 8) throw new Error("They don't have a login yet, so set a temporary password of 8+ characters");
      [user] = await tx
        .insert(schema.users)
        .values({ email, name: input.name.trim() || email, passwordHash: await hashPassword(input.password) })
        .returning();
    }
    const added = await tx
      .insert(schema.memberships)
      .values({ userId: user.id, orgId: input.orgId, role: input.role, locationId: input.locationId })
      .onConflictDoNothing()
      .returning({ id: schema.memberships.id });
    if (!added.length) throw new Error("That person is already on your team");
    return { isNew };
  });
}

/**
 * A scanned card that isn't from the current business: finds which of the person's other
 * businesses it belongs to. Never looks outside the businesses they work for.
 */
export async function findCardBusiness(
  userId: string,
  currentOrgId: string,
  card: { customerId?: string; member?: string; giftCode?: string },
): Promise<MyBusiness | null> {
  const others = (await listMyBusinesses(userId)).filter((b) => b.id !== currentOrgId && b.access);
  if (!others.length) return null;
  const ids = others.map((b) => b.id);
  const c = schema.customers;
  const member = card.member ? memberNumberFrom(card.member) : null;
  const gift = card.giftCode ? normalizeGiftCode(card.giftCode) : null;
  let hits: { orgId: string }[] = [];
  if (gift) {
    hits = await db
      .select({ orgId: schema.giftCards.orgId })
      .from(schema.giftCards)
      .where(and(inArray(schema.giftCards.orgId, ids), eq(schema.giftCards.code, gift)));
  } else if (member) {
    hits = await db
      .select({ orgId: c.orgId })
      .from(c)
      .where(and(inArray(c.orgId, ids), sql`left(${c.id}::text, 8) = ${member.toLowerCase()}`));
  } else if (card.customerId && isUuid(card.customerId)) {
    hits = await db.select({ orgId: c.orgId }).from(c).where(and(inArray(c.orgId, ids), eq(c.id, card.customerId)));
  }
  return others.find((b) => b.id === hits[0]?.orgId) ?? null;
}
