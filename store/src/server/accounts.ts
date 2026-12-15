import "server-only";
import { and, desc, eq, gt, isNull, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { appUrl } from "./config";
import { sendEmail } from "./email";

/**
 * Customer accounts: password sign-in (PBKDF2-SHA256 via WebCrypto, which Workers
 * support up to 100,000 rounds), Google sign-in, email verification and password reset.
 * Session cookies and email links are random tokens; only their SHA-256 is stored.
 */

export const SESSION_COOKIE = "ag_customer";
export const SESSION_DAYS = 30;
const ITERATIONS = 100_000;
const MAX_FAILS = 5;
const LOCK_MINUTES = 15;
const RESET_MINUTES = 60;
const VERIFY_HOURS = 48;

export type Customer = typeof schema.customers.$inferSelect;

export class AccountError extends Error {}

const enc = new TextEncoder();
const b64 = (b: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

export function newToken() {
  return b64(crypto.getRandomValues(new Uint8Array(32)));
}

export async function sha256(s: string) {
  return b64(await crypto.subtle.digest("SHA-256", enc.encode(s)));
}

async function pbkdf2(password: string, salt: Uint8Array, iterations: number) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations }, key, 256));
}

/** "pbkdf2$<rounds>$<salt>$<hash>" */
export async function hashPassword(password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${ITERATIONS}$${b64(salt)}$${b64(await pbkdf2(password, salt, ITERATIONS))}`;
}

export async function verifyPassword(password: string, stored: string) {
  const [alg, rounds, salt, hash] = stored.split("$");
  if (alg !== "pbkdf2" || !rounds || !salt || !hash) return false;
  const got = await pbkdf2(password, unb64(salt), Number(rounds));
  const want = unb64(hash);
  if (got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ want[i];
  return diff === 0;
}

export function passwordProblem(password: string): string | null {
  if (password.length < 8) return "Use at least 8 characters for your password.";
  if (password.length > 200) return "That password is too long.";
  return null;
}

export const normEmail = (e: string) => e.trim().toLowerCase();

export async function findCustomerByEmail(email: string) {
  return db.query.customers.findFirst({ where: eq(schema.customers.email, normEmail(email)) });
}

/** A new password account. Sends a link to confirm the email (needed to see past orders). */
export async function signUp(input: { email: string; password: string; name?: string | null; marketingOptIn?: boolean }) {
  const email = normEmail(input.email);
  const problem = passwordProblem(input.password);
  if (problem) throw new AccountError(problem);
  const existing = await findCustomerByEmail(email);
  if (existing?.passwordHash) throw new AccountError("There's already an account with that email. Sign in, or reset your password.");
  const passwordHash = await hashPassword(input.password);
  let customer: Customer;
  if (existing) {
    // Signed up with Google before: add a password. Only the email owner can then verify it.
    [customer] = await db.update(schema.customers).set({ passwordHash, name: existing.name ?? input.name ?? null, ...(input.marketingOptIn ? { marketingOptIn: true } : {}) }).where(eq(schema.customers.id, existing.id)).returning();
  } else {
    [customer] = await db.insert(schema.customers).values({ email, passwordHash, name: input.name || null, marketingOptIn: !!input.marketingOptIn }).returning();
  }
  if (!customer.emailVerifiedAt) await sendVerifyEmail(customer);
  return customer;
}

/** Checks a password, locking the account for a while after repeated misses. */
export async function signInWithPassword(emailIn: string, password: string) {
  const c = await findCustomerByEmail(emailIn);
  const wrong = new AccountError("That email and password don't match.");
  if (!c || !c.passwordHash) {
    await hashPassword(password); // same work either way, so timing doesn't reveal which emails have accounts
    throw wrong;
  }
  if (c.lockedUntil && c.lockedUntil.getTime() > Date.now()) {
    throw new AccountError(`Too many tries. Please wait ${LOCK_MINUTES} minutes or reset your password.`);
  }
  if (!(await verifyPassword(password, c.passwordHash))) {
    const fails = c.failedLogins + 1;
    await db
      .update(schema.customers)
      .set(fails >= MAX_FAILS ? { failedLogins: 0, lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60_000) } : { failedLogins: fails })
      .where(eq(schema.customers.id, c.id));
    throw wrong;
  }
  if (c.failedLogins || c.lockedUntil) await db.update(schema.customers).set({ failedLogins: 0, lockedUntil: null }).where(eq(schema.customers.id, c.id));
  return c;
}

/** Google already verified the email. Links by Google id, then by email. */
export async function signInWithGoogle(p: { sub: string; email: string; name?: string | null }) {
  const email = normEmail(p.email);
  const bySub = await db.query.customers.findFirst({ where: eq(schema.customers.googleSub, p.sub) });
  if (bySub) return bySub;
  const byEmail = await findCustomerByEmail(email);
  if (byEmail) {
    const [c] = await db
      .update(schema.customers)
      .set({ googleSub: p.sub, emailVerifiedAt: byEmail.emailVerifiedAt ?? new Date(), name: byEmail.name ?? p.name ?? null })
      .where(eq(schema.customers.id, byEmail.id))
      .returning();
    return c;
  }
  const [c] = await db.insert(schema.customers).values({ email, googleSub: p.sub, name: p.name || null, emailVerifiedAt: new Date() }).returning();
  return c;
}

// ---------- sessions ----------

export async function createSession(customerId: string) {
  const token = newToken();
  await db.insert(schema.customerSessions).values({
    tokenHash: await sha256(token),
    customerId,
    expiresAt: new Date(Date.now() + SESSION_DAYS * 86_400_000),
  });
  return token;
}

export async function customerForSession(token: string | undefined | null) {
  if (!token || token.length > 100) return null;
  const row = await db
    .select({ customer: schema.customers })
    .from(schema.customerSessions)
    .innerJoin(schema.customers, eq(schema.customers.id, schema.customerSessions.customerId))
    .where(and(eq(schema.customerSessions.tokenHash, await sha256(token)), gt(schema.customerSessions.expiresAt, new Date())))
    .get();
  return row?.customer ?? null;
}

export async function endSession(token: string | undefined | null) {
  if (token) await db.delete(schema.customerSessions).where(eq(schema.customerSessions.tokenHash, await sha256(token)));
}

// ---------- email links ----------

async function issueToken(customerId: string, kind: "verify" | "reset", ms: number) {
  const token = newToken();
  await db.insert(schema.authTokens).values({ tokenHash: await sha256(token), customerId, kind, expiresAt: new Date(Date.now() + ms) });
  return token;
}

/** Uses up a link. Returns the customer, or null if it's wrong, used or expired. */
async function redeemToken(token: string, kind: "verify" | "reset") {
  if (!token || token.length > 100) return null;
  const tokenHash = await sha256(token);
  const [row] = await db
    .update(schema.authTokens)
    .set({ usedAt: new Date() })
    .where(and(eq(schema.authTokens.tokenHash, tokenHash), eq(schema.authTokens.kind, kind), isNull(schema.authTokens.usedAt), gt(schema.authTokens.expiresAt, new Date())))
    .returning();
  if (!row) return null;
  return (await db.query.customers.findFirst({ where: eq(schema.customers.id, row.customerId) })) ?? null;
}

export async function sendVerifyEmail(c: Customer) {
  const token = await issueToken(c.id, "verify", VERIFY_HOURS * 3_600_000);
  return sendEmail({
    to: c.email,
    subject: "Confirm your AttireGeeks account",
    text: `Hi${c.name ? ` ${c.name}` : ""},\n\nConfirm your email to finish setting up your AttireGeeks account:\n${appUrl(`/account/verify?token=${token}`)}\n\nThe link works for ${VERIFY_HOURS} hours. If you didn't sign up, you can ignore this email.\n\nAttireGeeks`,
  });
}

export async function verifyEmail(token: string) {
  const c = await redeemToken(token, "verify");
  if (!c) return null;
  await db.update(schema.customers).set({ emailVerifiedAt: c.emailVerifiedAt ?? new Date() }).where(eq(schema.customers.id, c.id));
  return c;
}

/** Always "succeeds" so the form doesn't reveal which emails have accounts. */
export async function requestPasswordReset(email: string) {
  const c = await findCustomerByEmail(email);
  if (!c) return;
  const token = await issueToken(c.id, "reset", RESET_MINUTES * 60_000);
  await sendEmail({
    to: c.email,
    subject: "Reset your AttireGeeks password",
    text: `Hi${c.name ? ` ${c.name}` : ""},\n\nChoose a new password here:\n${appUrl(`/account/reset?token=${token}`)}\n\nThe link works for ${RESET_MINUTES} minutes and only once. If you didn't ask for this, you can ignore this email.\n\nAttireGeeks`,
  });
}

/** Sets the new password, confirms the email (the link proved they own it) and signs out every other browser. */
export async function resetPassword(token: string, password: string) {
  const problem = passwordProblem(password);
  if (problem) throw new AccountError(problem);
  const c = await redeemToken(token, "reset");
  if (!c) throw new AccountError("That reset link has expired or was already used. Please ask for a new one.");
  await db
    .update(schema.customers)
    .set({ passwordHash: await hashPassword(password), failedLogins: 0, lockedUntil: null, emailVerifiedAt: c.emailVerifiedAt ?? new Date() })
    .where(eq(schema.customers.id, c.id));
  await db.delete(schema.customerSessions).where(eq(schema.customerSessions.customerId, c.id));
  return c;
}

// ---------- account page ----------

/** Orders placed while signed in, plus orders with the same email once that email is verified. */
export async function ordersForCustomer(c: Customer) {
  const mine = c.emailVerifiedAt
    ? or(eq(schema.orders.customerId, c.id), sql`lower(${schema.orders.email}) = ${c.email}`)
    : eq(schema.orders.customerId, c.id);
  return db
    .select()
    .from(schema.orders)
    .where(and(mine, or(eq(schema.orders.paymentStatus, "paid"), eq(schema.orders.paymentStatus, "refunded"))))
    .orderBy(desc(schema.orders.createdAt))
    .limit(100);
}

/** Distinct shipping addresses from their past orders, newest first. */
export function addressesFrom(orders: (typeof schema.orders.$inferSelect)[]) {
  const seen = new Set<string>();
  const out: schema.Address[] = [];
  for (const o of orders) {
    const a = o.shippingAddress;
    if (!a) continue;
    const key = [a.line1, a.line2, a.city, a.postalCode, a.country].join("|").toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(a);
  }
  return out;
}
