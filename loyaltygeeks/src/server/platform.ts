import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { hashPassword } from "@/lib/auth-hash";
import { createBusiness } from "./onboarding";

/** Trial length given to businesses that sign up on their own. */
export const SELF_SIGNUP_TRIAL_DAYS = 14;
const SETUP_LINK_DAYS = 7;

const org = schema.organizations;
const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

/** Platform admins are listed by email in PLATFORM_ADMIN_EMAILS (comma separated). */
export function isPlatformAdmin(email: string) {
  const list = (process.env.PLATFORM_ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return list.includes(email.trim().toLowerCase());
}

/** SQL expressions for an org's access state, computed with the database clock. */
export const accessSql = {
  ok: sql<boolean>`(${org.suspendedAt} is null and (${org.plan} = 'active' or ${org.trialEndsAt} is null or ${org.trialEndsAt} > now()))`,
  daysLeft: sql<number | null>`case when ${org.plan} = 'trial' and ${org.trialEndsAt} is not null
    then greatest(0, ceil(extract(epoch from (${org.trialEndsAt} - now())) / 86400))::int end`,
};

export async function orgHasAccess(orgId: string) {
  const [r] = await db.select({ ok: accessSql.ok }).from(org).where(eq(org.id, orgId));
  return !!r?.ok;
}

export async function setTrialEnd(orgId: string, days: number) {
  await db
    .update(org)
    .set({ plan: "trial", trialEndsAt: sql`now() + make_interval(days => ${days})` })
    .where(eq(org.id, orgId));
}

/** Adds days on top of whatever is left (or from today if the trial already ended). */
export async function extendTrial(orgId: string, days: number) {
  if (!Number.isInteger(days) || days < 1 || days > 3650) throw new Error("Pick between 1 and 3650 days");
  await db
    .update(org)
    .set({
      plan: "trial",
      trialEndsAt: sql`greatest(coalesce(${org.trialEndsAt}, now()), now()) + make_interval(days => ${days})`,
    })
    .where(eq(org.id, orgId));
}

export async function setFullAccess(orgId: string) {
  await db.update(org).set({ plan: "active", trialEndsAt: null }).where(eq(org.id, orgId));
}

export async function setSuspended(orgId: string, suspended: boolean) {
  await db
    .update(org)
    .set({ suspendedAt: suspended ? sql`now()` : null })
    .where(eq(org.id, orgId));
}

export async function createSetupLink(userId: string) {
  const token = randomBytes(24).toString("base64url");
  await db.insert(schema.setupTokens).values({
    id: hashToken(token),
    userId,
    expiresAt: sql`now() + make_interval(days => ${SETUP_LINK_DAYS})`,
  });
  return token;
}

const RESET_LINK_MINUTES = 60;
const RESETS_PER_HOUR = 3;

/**
 * "Forgot password": a one-time link valid for an hour. Returns null when there's no
 * account with that email or too many links were asked for recently (the caller shows
 * the same message either way, so nobody can find out which emails have accounts).
 */
export async function createPasswordResetLink(email: string) {
  const [user] = await db
    .select({ id: schema.users.id, name: schema.users.name, email: schema.users.email })
    .from(schema.users)
    .where(eq(schema.users.email, email.trim().toLowerCase()));
  if (!user) return null;
  const [{ recent }] = await db
    .select({ recent: sql<number>`count(*)::int` })
    .from(schema.setupTokens)
    .where(and(eq(schema.setupTokens.userId, user.id), gt(schema.setupTokens.createdAt, sql`now() - interval '1 hour'`)));
  if (recent >= RESETS_PER_HOUR) return null;
  const token = randomBytes(24).toString("base64url");
  await db.insert(schema.setupTokens).values({
    id: hashToken(token),
    userId: user.id,
    expiresAt: sql`now() + make_interval(mins => ${RESET_LINK_MINUTES})`,
  });
  return { token, user };
}

/**
 * Break-glass login recovery for platform admins when email isn't set up.
 * The owner of the hosting account sets ADMIN_RECOVERY_CODE (16+ characters) as a secret,
 * uses it once on /recover, then deletes it. Only emails in PLATFORM_ADMIN_EMAILS qualify.
 */
export function adminRecoveryEnabled() {
  return (process.env.ADMIN_RECOVERY_CODE ?? "").trim().length >= 16;
}

export async function recoverAdminLogin(email: string, code: string) {
  const want = (process.env.ADMIN_RECOVERY_CODE ?? "").trim();
  const a = createHash("sha256").update(code.trim()).digest();
  const b = createHash("sha256").update(want).digest();
  const codeOk = want.length >= 16 && timingSafeEqual(a, b);
  // Log which check failed (never the values) so a failed recovery can be diagnosed.
  if (!codeOk) {
    console.warn(`admin recovery: code mismatch (entered ${code.trim().length} chars, expected ${want.length})`);
    return null;
  }
  if (!isPlatformAdmin(email)) {
    console.warn("admin recovery: email is not in PLATFORM_ADMIN_EMAILS");
    return null;
  }
  const clean = email.trim().toLowerCase();
  const [user] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, clean));
  if (user) return createSetupLink(user.id);
  // The admin never had an account: make one (with its own HQ business, full access) and
  // let them choose the password on the setup page.
  console.warn("admin recovery: no account for admin email, creating one");
  const r = await createBusiness({
    businessName: "LoyaltyGeeks HQ",
    locationName: "Main",
    ownerName: "Admin",
    email: clean,
    password: randomBytes(32).toString("base64url"),
  });
  await setFullAccess(r.org.id);
  return createSetupLink(r.user.id);
}

/** Admin creates a business for someone else. The owner picks a password with the returned link. */
export async function adminCreateBusiness(input: {
  businessName: string;
  locationName: string;
  ownerName: string;
  email: string;
  trialDays: number | null; // null = full access, no trial
}) {
  if (input.trialDays !== null && (!Number.isInteger(input.trialDays) || input.trialDays < 1 || input.trialDays > 3650)) {
    throw new Error("Pick a trial between 1 and 3650 days");
  }
  const r = await createBusiness({
    businessName: input.businessName,
    locationName: input.locationName,
    ownerName: input.ownerName,
    email: input.email,
    // Unusable until the owner opens their setup link.
    password: randomBytes(32).toString("base64url"),
  });
  if (input.trialDays === null) await setFullAccess(r.org.id);
  else await setTrialEnd(r.org.id, input.trialDays);
  const token = await createSetupLink(r.user.id);
  return { org: r.org, loc: r.loc, user: r.user, token };
}

export async function ownerOf(orgId: string) {
  const [o] = await db
    .select({ id: schema.users.id, email: schema.users.email, name: schema.users.name })
    .from(schema.memberships)
    .innerJoin(schema.users, eq(schema.users.id, schema.memberships.userId))
    .where(and(eq(schema.memberships.orgId, orgId), eq(schema.memberships.role, "owner")))
    .orderBy(schema.memberships.id)
    .limit(1);
  return o ?? null;
}

export async function listBusinesses() {
  const owners = db
    .selectDistinctOn([schema.memberships.orgId], {
      orgId: schema.memberships.orgId,
      email: schema.users.email,
      name: schema.users.name,
    })
    .from(schema.memberships)
    .innerJoin(schema.users, eq(schema.users.id, schema.memberships.userId))
    .where(eq(schema.memberships.role, "owner"))
    .orderBy(schema.memberships.orgId, schema.users.createdAt)
    .as("owners");
  return db
    .select({
      id: org.id,
      name: org.name,
      slug: org.slug,
      plan: org.plan,
      trialEndsAt: sql<string | null>`to_char(${org.trialEndsAt}, 'Mon DD, YYYY')`,
      createdAt: sql<string>`to_char(${org.createdAt}, 'Mon DD, YYYY')`,
      suspended: sql<boolean>`${org.suspendedAt} is not null`,
      ok: accessSql.ok,
      daysLeft: accessSql.daysLeft,
      ownerEmail: owners.email,
      ownerName: owners.name,
      locations: sql<number>`(select count(*)::int from ${schema.locations} l where l.org_id = ${org.id})`,
      customers: sql<number>`(select count(*)::int from ${schema.customers} c where c.org_id = ${org.id})`,
      orders30d: sql<number>`(select count(*)::int from ${schema.orders} o where o.org_id = ${org.id} and o.created_at > now() - interval '30 days')`,
      lastLogin: sql<string | null>`(select to_char(max(s.created_at), 'Mon DD, YYYY') from ${schema.sessions} s
        join ${schema.memberships} m on m.user_id = s.user_id where m.org_id = ${org.id})`,
    })
    .from(org)
    .leftJoin(owners, eq(owners.orgId, org.id))
    .orderBy(desc(org.createdAt));
}

/** Finds a live setup link. */
export async function findSetupToken(token: string) {
  const [row] = await db
    .select({ userId: schema.setupTokens.userId, email: schema.users.email, name: schema.users.name })
    .from(schema.setupTokens)
    .innerJoin(schema.users, eq(schema.users.id, schema.setupTokens.userId))
    .where(
      and(
        eq(schema.setupTokens.id, hashToken(token)),
        isNull(schema.setupTokens.usedAt),
        gt(schema.setupTokens.expiresAt, sql`now()`),
      ),
    );
  return row ?? null;
}

/** Sets the password and burns the link. Returns the user id. */
export async function redeemSetupToken(token: string, password: string) {
  if (password.length < 8) throw new Error("Use a password with at least 8 characters");
  const passwordHash = await hashPassword(password);
  return db.transaction(async (tx) => {
    const [t] = await tx
      .update(schema.setupTokens)
      .set({ usedAt: sql`now()` })
      .where(
        and(
          eq(schema.setupTokens.id, hashToken(token)),
          isNull(schema.setupTokens.usedAt),
          gt(schema.setupTokens.expiresAt, sql`now()`),
        ),
      )
      .returning({ userId: schema.setupTokens.userId });
    if (!t) throw new Error("This link has expired or was already used. Ask for a new one.");
    await tx.update(schema.users).set({ passwordHash }).where(eq(schema.users.id, t.userId));
    // A new password logs out every other session, and other unused links stop working.
    await tx.delete(schema.sessions).where(eq(schema.sessions.userId, t.userId));
    await tx
      .update(schema.setupTokens)
      .set({ usedAt: sql`now()` })
      .where(and(eq(schema.setupTokens.userId, t.userId), isNull(schema.setupTokens.usedAt)));
    return t.userId;
  });
}
