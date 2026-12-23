import "server-only";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { createHash, randomBytes } from "node:crypto";
import { hashPassword, verifyPassword } from "./auth-hash";
import { and, eq, gt, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { accessSql, isPlatformAdmin } from "@/server/platform";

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
  /** false when the trial ended or the business is suspended */
  access: boolean;
  /** days left on a trial with an end date, else null */
  trialDaysLeft: number | null;
  /** can open /admin */
  isAdmin: boolean;
};

export async function getAuth(): Promise<AuthContext | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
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
    .where(and(eq(schema.sessions.id, hashToken(token)), gt(schema.sessions.expiresAt, sql`now()`)))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  return { ...row, isAdmin: await isPlatformAdmin(row.user.email) };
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
