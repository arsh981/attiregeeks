import "server-only";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { createHash, randomBytes } from "node:crypto";
import { hashPassword, verifyPassword } from "./auth-hash";
import { and, asc, eq, gt, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { BUSINESS_COOKIE } from "@/lib/business-cookie";
import { accessSql, isPlatformAdmin } from "@/server/platform";

const COOKIE = "lg_session";
const SESSION_DAYS = 30;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

export { hashPassword, verifyPassword };

export async function createSession(userId: string) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400_000);
  await db.insert(schema.sessions).values({ id: hashToken(token), userId, expiresAt });
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export async function destroySession() {
  const store = await cookies();
  const token = store.get(COOKIE)?.value;
  if (token) await db.delete(schema.sessions).where(eq(schema.sessions.id, hashToken(token)));
  store.delete(COOKIE);
}

/** The id of this browser's sign-in, for rows that must go away when it ends. Check getAuth() first. */
export async function currentSessionId() {
  const token = (await cookies()).get(COOKIE)?.value;
  return token ? hashToken(token) : null;
}

export type AuthContext = {
  user: { id: string; name: string; email: string };
  org: typeof schema.organizations.$inferSelect;
  role: "owner" | "manager" | "staff";
  /** null = all locations */
  locationScope: string | null;
  /** false when the trial ended or the business is suspended */
  access: boolean;
  /** days left on a trial with an end date, else null */
  trialDaysLeft: number | null;
  /** can open /admin */
  isAdmin: boolean;
  /** a platform admin working in a business they aren't on the team of (opened from /admin) */
  viaAdmin: boolean;
};

/** Remembers which business this device is working in. getAuth() still checks the membership every time. */
export async function setCurrentBusiness(orgId: string) {
  (await cookies()).set(BUSINESS_COOKIE, orgId, {
    // Not a secret, and the open page has to read it (see BusinessGuard).
    httpOnly: false,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 365 * 86400,
  });
}

export async function clearCurrentBusiness() {
  (await cookies()).delete(BUSINESS_COOKIE);
}

/**
 * The signed-in person and the business they're working in: the one picked in the business
 * menu, or the first one they joined. With onlyOrgId, that business or nothing. Deleted
 * businesses don't count. Platform admins can also pick a business they don't belong to,
 * and get the same control as its owner.
 */
export async function getAuth(onlyOrgId?: string): Promise<AuthContext | null> {
  const store = await cookies();
  const token = store.get(COOKIE)?.value;
  if (!token) return null;
  const picked = store.get(BUSINESS_COOKIE)?.value ?? "";
  const rows = await db
    .select({
      user: { id: schema.users.id, name: schema.users.name, email: schema.users.email },
      org: schema.organizations,
      role: schema.memberships.role,
      locationScope: schema.memberships.locationId,
      access: accessSql.ok,
      trialDaysLeft: accessSql.daysLeft,
    })
    .from(schema.sessions)
    .innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId))
    .innerJoin(schema.memberships, eq(schema.memberships.userId, schema.users.id))
    .innerJoin(schema.organizations, eq(schema.organizations.id, schema.memberships.orgId))
    .where(
      and(
        eq(schema.sessions.id, hashToken(token)),
        gt(schema.sessions.expiresAt, sql`now()`),
        isNull(schema.organizations.deletedAt),
        onlyOrgId ? eq(schema.memberships.orgId, onlyOrgId) : undefined,
      ),
    )
    .orderBy(
      ...(UUID.test(picked) ? [sql`(${schema.memberships.orgId} = ${picked}::uuid) desc`] : []),
      asc(schema.memberships.createdAt),
      asc(schema.memberships.id),
    )
    .limit(1);
  const row = rows[0];
  const wanted = onlyOrgId ?? picked;
  if (UUID.test(wanted) && row?.org.id !== wanted.toLowerCase()) {
    const asAdmin = await adminAuth(token, wanted);
    if (asAdmin) return asAdmin;
  }
  if (!row) return null;
  return { ...row, isAdmin: await isPlatformAdmin(row.user.email), viaAdmin: false };
}

/** Owner-level access to any business, only for someone who is a platform admin right now. */
async function adminAuth(token: string, orgId: string): Promise<AuthContext | null> {
  const [user] = await db
    .select({ id: schema.users.id, name: schema.users.name, email: schema.users.email })
    .from(schema.sessions)
    .innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId))
    .where(and(eq(schema.sessions.id, hashToken(token)), gt(schema.sessions.expiresAt, sql`now()`)));
  if (!user || !(await isPlatformAdmin(user.email))) return null;
  const [o] = await db
    .select({ org: schema.organizations, access: accessSql.ok, trialDaysLeft: accessSql.daysLeft })
    .from(schema.organizations)
    .where(and(eq(schema.organizations.id, orgId), isNull(schema.organizations.deletedAt)));
  if (!o) return null;
  return { ...o, user, role: "owner", locationScope: null, isAdmin: true, viaAdmin: true };
}

export async function requireAuth(minRole: "owner" | "manager" | "staff" = "staff"): Promise<AuthContext> {
  const auth = await getAuth();
  if (!auth) redirect("/login");
  if (!auth.access && !auth.isAdmin) redirect("/expired");
  const rank = { staff: 0, manager: 1, owner: 2 } as const;
  if (rank[auth.role] < rank[minRole]) redirect(`/dashboard?error=${encodeURIComponent("You don't have access to that page")}`);
  return auth;
}

/** The download holds every store's customers, so staff and single-store managers can't take it. */
export function canExportCustomers(auth: Pick<AuthContext, "role" | "locationScope">) {
  return auth.role === "owner" || (auth.role === "manager" && !auth.locationScope);
}

/** A store's own accounts (Stripe, couriers) and delivery settings: owners, and the manager of a single store for that store. */
export async function requireStoreAccess(): Promise<AuthContext> {
  const auth = await requireAuth("manager");
  if (auth.role === "manager" && !auth.locationScope) redirect(`/dashboard?error=${encodeURIComponent("You don't have access to that page")}`);
  return auth;
}

/** Throws if the signed-in user cannot act on this location. */
export function assertLocationAccess(auth: AuthContext, locationId: string) {
  if (auth.locationScope && auth.locationScope !== locationId) {
    throw new Error("You don't have access to this location");
  }
}

/** Only platform admins get through; everyone else sees a 404 so the page stays hidden. */
export async function requirePlatformAdmin(): Promise<AuthContext> {
  const auth = await getAuth();
  if (!auth?.isAdmin) notFound();
  return auth;
}

/** The location a form is about, if it's in this business and this person may work in it. */
export async function locationFor(auth: AuthContext, id: string) {
  assertLocationAccess(auth, id);
  const [loc] = UUID.test(id)
    ? await db.select().from(schema.locations).where(and(eq(schema.locations.id, id), eq(schema.locations.orgId, auth.org.id)))
    : [];
  if (!loc) throw new Error("Location not found");
  return loc;
}
