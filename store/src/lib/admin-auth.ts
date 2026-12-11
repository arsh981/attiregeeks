import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

const COOKIE = "ag_admin";

function expectedToken() {
  const pw = process.env.ADMIN_PASSWORD;
  if (!pw) return null;
  return createHmac("sha256", pw).update("attiregeeks-admin-v1").digest("base64url");
}

function same(a: string, b: string) {
  return a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

export function passwordMatches(input: string) {
  const pw = process.env.ADMIN_PASSWORD;
  return !!pw && same(input, pw);
}

export async function isAdmin() {
  const want = expectedToken();
  const got = (await cookies()).get(COOKIE)?.value;
  return !!want && !!got && same(got, want);
}

export async function requireAdmin() {
  if (!(await isAdmin())) redirect("/admin/login");
}

export async function signIn() {
  (await cookies()).set(COOKIE, expectedToken()!, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
}

export async function signOut() {
  (await cookies()).delete(COOKIE);
}
