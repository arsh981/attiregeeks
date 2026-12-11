import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { hashPassword, verifyPassword } from "./auth-hash";
import { and, eq, gt, sql } from "drizzle-orm";
import { db, schema } from "@/db";

const COOKIE = "lg_session";
const SESSION_DAYS = 30;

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

export type AuthContext = {
  user: { id: string; name: string; email: string };
  org: typeof schema.organizations.$inferSelect;
  role: "owner" | "manager" | "staff";
  /** null = all locations */
  locationScope: string | null;
  /** True when a super admin has opened this business from /admin. */
  impersonating?: boolean;
};

// ---- Super admin ----
// The platform owner. Set SUPER_ADMIN_EMAIL and SUPER_ADMIN_PASSWORD in the environment;
// they log in at /admin/login and can see and open every business.

/** Cookie holding the business a super admin has opened from /admin. */
export const ADMIN_ORG_COOKIE = "lg_admin_org";

export function superAdminEmail(): string | null {
  return (process.env.SUPER_ADMIN_EMAIL ?? "").trim().toLowerCase() || null;
}

export function isSuperAdminEmail(email: string) {
  const admin = superAdminEmail();
  return !!admin && email.trim().toLowerCase() === admin;
}

/** Checks a password against SUPER_ADMIN_PASSWORD in constant time. */
export function checkSuperAdminPassword(pw: string) {
  const expected = process.env.SUPER_ADMIN_PASSWORD ?? "";
  if (expected.length < 8) return false;
  const a = createHash("sha256").update(pw).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

async function sessionUser() {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const [row] = await db
    .select({ id: schema.users.id, name: schema.users.name, email: schema.users.email })
    .from(schema.sessions)
    .innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId))
    .where(and(eq(schema.sessions.id, hashToken(token)), gt(schema.sessions.expiresAt, sql`now()`)))
    .limit(1);
  return row ?? null;
}

export async function getSuperAdmin() {
  const user = await sessionUser();
  return user && isSuperAdminEmail(user.email) ? user : null;
}

export async function requireSuperAdmin() {
  const admin = await getSuperAdmin();
  if (!admin) redirect("/admin/login");
  return admin;
}

export async function getAuth(): Promise<AuthContext | null> {
  const store = await cookies();
  const token = store.get(COOKIE)?.value;
  if (!token) return null;

  // A super admin who opened a business from /admin acts as its owner.
  const adminOrgId = store.get(ADMIN_ORG_COOKIE)?.value;
  if (adminOrgId) {
    const admin = await getSuperAdmin();
    if (admin) {
      const [org] = await db
        .select()
        .from(schema.organizations)
        .where(sql`${schema.organizations.id}::text = ${adminOrgId}`)
        .limit(1);
      if (org) return { user: admin, org, role: "owner", locationScope: null, impersonating: true };
    }
  }

  const rows = await db
    .select({
      user: { id: schema.users.id, name: schema.users.name, email: schema.users.email },
      org: schema.organizations,
      role: schema.memberships.role,
      locationScope: schema.memberships.locationId,
    })
    .from(schema.sessions)
    .innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId))
    .innerJoin(schema.memberships, eq(schema.memberships.userId, schema.users.id))
    .innerJoin(schema.organizations, eq(schema.organizations.id, schema.memberships.orgId))
    .where(and(eq(schema.sessions.id, hashToken(token)), gt(schema.sessions.expiresAt, sql`now()`)))
    .limit(1);
  return rows[0] ?? null;
}

export async function requireAuth(minRole: "owner" | "manager" | "staff" = "staff"): Promise<AuthContext> {
  const auth = await getAuth();
  if (!auth) redirect("/login");
  const rank = { staff: 0, manager: 1, owner: 2 } as const;
  if (rank[auth.role] < rank[minRole]) redirect(`/dashboard?error=${encodeURIComponent("You don't have access to that page")}`);
  return auth;
}

/** Throws if the signed-in user cannot act on this location. */
export function assertLocationAccess(auth: AuthContext, locationId: string) {
  if (auth.locationScope && auth.locationScope !== locationId) {
    throw new Error("You don't have access to this location");
  }
}
