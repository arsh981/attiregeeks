import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, desc, eq, gt, inArray, isNull, sql, type SQLWrapper } from "drizzle-orm";
import { db, schema } from "@/db";
import { hashPassword, verifyPassword } from "@/lib/auth-hash";
import { createBusiness } from "./onboarding";
import { stripe, stripeEnabled } from "./stripe";

/** Trial length given to businesses that sign up on their own. */
export const SELF_SIGNUP_TRIAL_DAYS = 14;
const SETUP_LINK_DAYS = 7;

const org = schema.organizations;
const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

const normEmail = (e: string) => e.trim().toLowerCase();

/** Admins listed in PLATFORM_ADMIN_EMAILS (comma separated). They can't be removed from the UI. */
export function envAdminEmails() {
  return (process.env.PLATFORM_ADMIN_EMAILS ?? "").split(",").map(normEmail).filter(Boolean);
}

export function isEnvAdmin(email: string) {
  return envAdminEmails().includes(normEmail(email));
}

/**
 * True when the platform_admins table hasn't been created yet (migration 0006 not run).
 * Logins must keep working in that case, with only PLATFORM_ADMIN_EMAILS as admins.
 */
function missingTable(e: unknown): boolean {
  const err = e as { code?: string; cause?: unknown } | null;
  if (!err) return false;
  return err.code === "42P01" || missingTable(err.cause);
}

/** Platform admins: everyone in PLATFORM_ADMIN_EMAILS plus everyone added on /admin. */
export async function isPlatformAdmin(email: string) {
  if (isEnvAdmin(email)) return true;
  try {
    const [row] = await db
      .select({ email: schema.platformAdmins.email })
      .from(schema.platformAdmins)
      .where(eq(schema.platformAdmins.email, normEmail(email)));
    return !!row;
  } catch (e) {
    if (missingTable(e)) {
      console.warn("platform_admins table is missing: run the database migrations");
      return false;
    }
    throw e;
  }
}

export type PlatformAdminRow = {
  email: string;
  name: string | null;
  fromEnv: boolean;
  addedBy: string | null;
  addedOn: string | null;
  hasLogin: boolean;
  lastLogin: string | null;
};

export async function listPlatformAdmins(): Promise<PlatformAdminRow[]> {
  const added = await db
    .select({
      email: schema.platformAdmins.email,
      addedBy: schema.platformAdmins.addedBy,
      addedOn: sql<string>`to_char(${schema.platformAdmins.createdAt}, 'Mon DD, YYYY')`,
    })
    .from(schema.platformAdmins)
    .orderBy(schema.platformAdmins.createdAt)
    .catch((e) => {
      if (missingTable(e)) return [];
      throw e;
    });
  const env = envAdminEmails();
  const emails = [...new Set([...env, ...added.map((a) => a.email)])];
  if (!emails.length) return [];
  const users = await db
    .select({
      email: schema.users.email,
      name: schema.users.name,
      lastLogin: sql<string | null>`(select to_char(max(s.created_at), 'Mon DD, YYYY') from ${schema.sessions} s where s.user_id = "users"."id")`,
    })
    .from(schema.users)
    .where(inArray(schema.users.email, emails));
  const byEmail = new Map(users.map((u) => [u.email, u]));
  return emails.map((email) => {
    const a = added.find((x) => x.email === email);
    const u = byEmail.get(email);
    return {
      email,
      name: u?.name ?? null,
      fromEnv: env.includes(email),
      addedBy: a?.addedBy ?? null,
      addedOn: a?.addedOn ?? null,
      hasLogin: !!u,
      lastLogin: u?.lastLogin ?? null,
    };
  });
}

/**
 * Makes someone a platform admin. If they have no LoyaltyGeeks login yet, one is made
 * (with its own admin workspace on full access) and a setup link is returned so they can
 * choose a password. Existing users just gain admin rights on their next page load.
 */
export async function addPlatformAdmin(input: { name: string; email: string; addedBy: string }) {
  const email = normEmail(input.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Enter a valid email");
  if (await isPlatformAdmin(email)) throw new Error("That person is already an admin");
  const [user] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email));
  let token: string | null = null;
  // Someone whose only business was deleted needs a workspace too, or they couldn't sign in.
  if (!user || (await onlyDeletedBusinesses(user.id))) {
    const name = input.name.trim();
    if (!name) throw new Error("Enter the new admin's name");
    const r = await createBusiness({
      businessName: `${name} (LoyaltyGeeks admin)`,
      locationName: "Main",
      ownerName: name,
      email,
      // Unusable until they open their setup link.
      password: randomBytes(32).toString("base64url"),
      allowExistingOwner: true,
    });
    await setFullAccess(r.org.id);
    if (r.isNewUser) token = await createSetupLink(r.user.id);
  }
  await db.insert(schema.platformAdmins).values({ email, addedBy: normEmail(input.addedBy) });
  return { email, token };
}

/** Takes admin rights away. Their login stays. Admins from PLATFORM_ADMIN_EMAILS and yourself can't be removed. */
export async function removePlatformAdmin(email: string, by: string) {
  const clean = normEmail(email);
  if (clean === normEmail(by)) throw new Error("You can't remove yourself");
  if (isEnvAdmin(clean)) throw new Error("This admin is set in PLATFORM_ADMIN_EMAILS on the server, so remove them there");
  const gone = await db.delete(schema.platformAdmins).where(eq(schema.platformAdmins.email, clean)).returning();
  if (!gone.length) throw new Error("That person isn't an admin");
}

/** New setup link for an admin's login (when they lost theirs or never set a password). */
export async function adminSetupLink(email: string) {
  const clean = normEmail(email);
  if (!(await isPlatformAdmin(clean))) throw new Error("That person isn't an admin");
  const [user] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, clean));
  if (!user) throw new Error("This admin has no login yet. They can use Forgot password after signing up.");
  return createSetupLink(user.id);
}

/** SQL expressions for an org's access state, computed with the database clock. */
export const accessSql = {
  ok: sql<boolean>`(${org.deletedAt} is null and ${org.suspendedAt} is null and (${org.plan} = 'active' or ${org.trialEndsAt} is null or ${org.trialEndsAt} > now()))`,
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

/**
 * Any business that connects Clover uses LoyaltyGeeks free, with no plan billing (Clover
 * requires app fees to go through Clover). A paid Stripe plan it had is cancelled now.
 */
export async function setFreeViaClover(orgId: string) {
  const [o] = await db.select().from(org).where(eq(org.id, orgId));
  if (!o) return;
  // Mark it free first, so the Stripe "subscription deleted" webhook doesn't lock it out.
  await db.update(org).set({ plan: "active", trialEndsAt: null, freeViaClover: true }).where(eq(org.id, orgId));
  if (o.stripeSubscriptionId && !ENDED_SUBSCRIPTION.includes(o.subscriptionStatus ?? "") && stripeEnabled()) {
    try {
      await stripe().subscriptions.cancel(o.stripeSubscriptionId);
    } catch (e) {
      if ((e as { code?: string }).code !== "resource_missing") {
        console.error(`billing: couldn't cancel the Stripe plan of ${orgId} after it connected Clover`, e);
      }
    }
  }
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
  if (!isEnvAdmin(email)) {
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

/**
 * Admin creates a business for someone else. A new owner picks a password with the returned
 * link; an owner who already has a login gets the business added to it, with no link (null).
 */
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
    allowExistingOwner: true,
  });
  if (input.trialDays === null) await setFullAccess(r.org.id);
  else await setTrialEnd(r.org.id, input.trialDays);
  const token = r.isNewUser ? await createSetupLink(r.user.id) : null;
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

/** Every business that isn't deleted, newest first, or just the one with this id. */
export async function listBusinesses(orgId?: string) {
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
      currency: org.currency,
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
      hasOrders: sql<boolean>`exists (select 1 from ${schema.orders} o where o.org_id = ${org.id})`,
      lastLogin: sql<string | null>`(select to_char(max(s.created_at), 'Mon DD, YYYY') from ${schema.sessions} s
        join ${schema.memberships} m on m.user_id = s.user_id where m.org_id = ${org.id})`,
    })
    .from(org)
    .leftJoin(owners, eq(owners.orgId, org.id))
    .where(and(isNull(org.deletedAt), orgId ? eq(org.id, orgId) : undefined))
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

/**
 * Someone changes their own password. Like a reset, it ends every session (the caller starts
 * a new one for this device) and cancels unused setup and reset links, so whoever set or
 * knew the old password can't get back in.
 */
export async function changeOwnPassword(userId: string, current: string, password: string) {
  const [user] = await db.select().from(schema.users).where(eq(schema.users.id, userId));
  if (!user || !(await verifyPassword(current, user.passwordHash))) throw new Error("Your current password isn't right");
  if (password.length < 8) throw new Error("Use a password with at least 8 characters");
  if (password === current) throw new Error("Pick a password that's different from your current one");
  const passwordHash = await hashPassword(password);
  await db.transaction(async (tx) => {
    await tx.update(schema.users).set({ passwordHash }).where(eq(schema.users.id, userId));
    await tx.delete(schema.sessions).where(eq(schema.sessions.userId, userId));
    await tx
      .update(schema.setupTokens)
      .set({ usedAt: sql`now()` })
      .where(and(eq(schema.setupTokens.userId, userId), isNull(schema.setupTokens.usedAt)));
  });
}

const ENDED_SUBSCRIPTION = ["canceled", "incomplete_expired"];

/** True when the confirm box says DELETE or the business name (any letter case, extra spaces ignored). */
export function deleteConfirmed(typed: string, businessName: string) {
  const t = typed.trim().replace(/\s+/g, " ").toLowerCase();
  return t === "delete" || t === businessName.trim().replace(/\s+/g, " ").toLowerCase();
}

/** How long a deleted business can be restored, as a Postgres interval. */
const KEEP_DELETED = sql`interval '1 month'`;

/** This user is on the team of a business that isn't deleted. */
const hasLiveBusiness = (userId: SQLWrapper) =>
  sql<boolean>`exists (select 1 from memberships lm join organizations lo on lo.id = lm.org_id where lm.user_id = ${userId} and lo.deleted_at is null)`;

/**
 * Deletes a business: it stops working everywhere right away (dashboard, scanner, store
 * pages, wallet cards, automations), but its data is kept for a month so restoreBusiness()
 * can bring it back. purgeDeletedBusinesses() then erases it. A live plan subscription is
 * canceled in Stripe first; restoring doesn't start it again. If it's the only business you,
 * or an admin from PLATFORM_ADMIN_EMAILS, belong to, it can't be deleted, so nobody locks
 * themselves or the owner out. Team members left without a business are signed out, and
 * stop being admins if they were added on /admin.
 */
export async function deleteBusiness(orgId: string, confirmName: string, byEmail: string) {
  const [o] = await db.select().from(org).where(and(eq(org.id, orgId), isNull(org.deletedAt)));
  if (!o) throw new Error("That business no longer exists");
  if (!deleteConfirmed(confirmName, o.name)) {
    throw new Error("Type DELETE in the box to confirm");
  }
  const members = await db
    .select({
      id: schema.users.id,
      email: schema.users.email,
      hasOther: sql<boolean>`exists (select 1 from memberships o join organizations oo on oo.id = o.org_id
        where o.user_id = ${schema.memberships.userId} and o.org_id <> ${orgId}::uuid and oo.deleted_at is null)`,
    })
    .from(schema.memberships)
    .innerJoin(schema.users, eq(schema.users.id, schema.memberships.userId))
    .where(eq(schema.memberships.orgId, orgId));
  for (const m of members) {
    if (m.hasOther) continue;
    if (m.email === normEmail(byEmail)) throw new Error("Your own login is on this business, so you can't delete it");
    if (isEnvAdmin(m.email)) {
      throw new Error(`${m.email} is a permanent admin (set in PLATFORM_ADMIN_EMAILS), so this business can't be deleted`);
    }
  }
  if (o.stripeSubscriptionId && !ENDED_SUBSCRIPTION.includes(o.subscriptionStatus ?? "")) {
    if (!stripeEnabled()) throw new Error("This business has a paid plan, and Stripe isn't set up here to cancel it");
    try {
      await stripe().subscriptions.cancel(o.stripeSubscriptionId);
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code !== "resource_missing") throw new Error("Couldn't cancel the plan in Stripe, so nothing was deleted");
    }
  }
  const ids = members.map((m) => m.id);
  await db.transaction(async (tx) => {
    await tx.update(org).set({ deletedAt: sql`now()`, deletedBy: normEmail(byEmail) }).where(eq(org.id, orgId));
    if (!ids.length) return;
    const stranded = await tx
      .select({ id: schema.users.id, email: schema.users.email })
      .from(schema.users)
      .where(and(inArray(schema.users.id, ids), sql`not ${hasLiveBusiness(schema.users.id)}`));
    if (!stranded.length) return;
    await tx.delete(schema.sessions).where(inArray(schema.sessions.userId, stranded.map((u) => u.id)));
    await tx.delete(schema.platformAdmins).where(inArray(schema.platformAdmins.email, stranded.map((u) => u.email)));
  });
  return { name: o.name };
}

/** Deleted businesses that can still be restored, latest first. */
export async function listDeletedBusinesses() {
  return db
    .select({
      id: org.id,
      name: org.name,
      deletedOn: sql<string>`to_char(${org.deletedAt}, 'Mon DD, YYYY')`,
      deletedBy: org.deletedBy,
      erasedOn: sql<string>`to_char(${org.deletedAt} + ${KEEP_DELETED}, 'Mon DD, YYYY')`,
      customers: sql<number>`(select count(*)::int from ${schema.customers} c where c.org_id = "organizations"."id")`,
    })
    .from(org)
    .where(sql`${org.deletedAt} + ${KEEP_DELETED} > now()`)
    .orderBy(desc(org.deletedAt));
}

/**
 * Brings a deleted business back with all its data; its team can log in again. A paid plan
 * that was canceled, and admin rights that were taken away, stay off.
 */
export async function restoreBusiness(orgId: string) {
  const [o] = await db
    .update(org)
    .set({ deletedAt: null, deletedBy: null })
    .where(and(eq(org.id, orgId), sql`${org.deletedAt} + ${KEEP_DELETED} > now()`))
    .returning({ name: org.name });
  if (!o) throw new Error("That business can't be restored anymore");
  return o;
}

/**
 * Erases businesses deleted over a month ago, for good: locations, customers, orders, wallet
 * cards and everything else (all tables cascade from organizations), plus the logins of team
 * members who don't belong to any other business. Runs daily. Safe to call at any time,
 * because it only touches businesses whose month is up.
 */
export async function purgeDeletedBusinesses(): Promise<number> {
  const due = sql`${org.deletedAt} + ${KEEP_DELETED} <= now()`;
  const orgs = await db.select({ id: org.id }).from(org).where(due);
  let erased = 0;
  for (const { id } of orgs) {
    await db.transaction(async (tx) => {
      const members = await tx.select({ id: schema.memberships.userId }).from(schema.memberships).where(eq(schema.memberships.orgId, id));
      const gone = await tx.delete(org).where(and(eq(org.id, id), due)).returning({ id: org.id });
      erased += gone.length;
      if (!gone.length || !members.length) return;
      await tx.delete(schema.users).where(
        and(
          inArray(schema.users.id, members.map((m) => m.id)),
          sql`not exists (select 1 from ${schema.memberships} m where m.user_id = ${schema.users.id})`,
        ),
      );
    });
  }
  return erased;
}

/** Every business this login belongs to was deleted, so there's nothing to sign in to. */
export async function onlyDeletedBusinesses(userId: string): Promise<boolean> {
  const rows = await db
    .select({ deletedAt: org.deletedAt })
    .from(schema.memberships)
    .innerJoin(org, eq(org.id, schema.memberships.orgId))
    .where(eq(schema.memberships.userId, userId));
  return rows.length > 0 && rows.every((r) => r.deletedAt);
}
