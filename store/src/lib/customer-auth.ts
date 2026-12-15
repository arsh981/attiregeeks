import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { createSession, customerForSession, endSession, SESSION_COOKIE, SESSION_DAYS } from "@/server/accounts";

/** The signed-in customer for this request, or null. */
export const currentCustomer = cache(async () => customerForSession((await cookies()).get(SESSION_COOKIE)?.value));

/** Only from server actions and route handlers (they can set cookies). */
export async function startCustomerSession(customerId: string) {
  const token = await createSession(customerId);
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_DAYS * 86_400,
  });
}

export async function endCustomerSession() {
  const jar = await cookies();
  await endSession(jar.get(SESSION_COOKIE)?.value);
  jar.delete(SESSION_COOKIE);
}

/** Only allow same-site paths after sign-in, never another site. */
export function safeNext(next: unknown) {
  return typeof next === "string" && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "/account";
}
