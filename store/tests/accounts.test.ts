import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, schema } from "@/db";
import {
  customerForSession,
  createSession,
  endSession,
  hashPassword,
  ordersForCustomer,
  requestPasswordReset,
  resetPassword,
  signInWithGoogle,
  signInWithPassword,
  signUp,
  verifyPassword,
  verifyEmail,
} from "@/server/accounts";
import { parseGoogleIdToken } from "@/server/google-auth";
import { resetDb } from "./helpers";

// Capture the links we would have emailed.
const sent: string[] = [];
vi.mock("@/server/email", () => ({
  sendEmail: async (e: { text: string }) => {
    sent.push(e.text);
    return true;
  },
}));
const linkToken = () => /token=([\w-]+)/.exec(sent.at(-1) ?? "")?.[1] ?? "";

describe("passwords", () => {
  it("hashes with a salt and checks correctly", async () => {
    const a = await hashPassword("correct horse");
    const b = await hashPassword("correct horse");
    expect(a).not.toBe(b);
    expect(a.startsWith("pbkdf2$100000$")).toBe(true);
    expect(await verifyPassword("correct horse", a)).toBe(true);
    expect(await verifyPassword("wrong horse", a)).toBe(false);
  });
});

describe("customer accounts", () => {
  beforeEach(async () => {
    sent.length = 0;
    await resetDb();
  });

  it("signs up, signs in, and rejects bad passwords", async () => {
    const c = await signUp({ email: " Sam@X.test ", password: "longenough", name: "Sam" });
    expect(c.email).toBe("sam@x.test");
    expect(c.passwordHash).not.toContain("longenough");
    expect(sent).toHaveLength(1); // confirm-email link
    await expect(signUp({ email: "sam@x.test", password: "another1234" })).rejects.toThrow(/already an account/);
    await expect(signUp({ email: "new@x.test", password: "short" })).rejects.toThrow(/8 characters/);
    expect((await signInWithPassword("SAM@x.test", "longenough")).id).toBe(c.id);
    await expect(signInWithPassword("sam@x.test", "nope-nope")).rejects.toThrow(/don't match/);
    await expect(signInWithPassword("nobody@x.test", "whatever1")).rejects.toThrow(/don't match/);
  });

  it("locks the account after 5 wrong passwords", async () => {
    await signUp({ email: "lock@x.test", password: "rightpass1" });
    for (let i = 0; i < 5; i++) await expect(signInWithPassword("lock@x.test", "wrongpass")).rejects.toThrow();
    await expect(signInWithPassword("lock@x.test", "rightpass1")).rejects.toThrow(/Too many tries/);
  });

  it("sessions work until signed out", async () => {
    const c = await signUp({ email: "s@x.test", password: "longenough" });
    const token = await createSession(c.id);
    expect((await customerForSession(token))?.id).toBe(c.id);
    expect(await customerForSession("forged")).toBeNull();
    await endSession(token);
    expect(await customerForSession(token)).toBeNull();
  });

  it("resets a password with a one-time link and signs out other browsers", async () => {
    const c = await signUp({ email: "r@x.test", password: "oldpassword" });
    const old = await createSession(c.id);
    await requestPasswordReset("R@x.test");
    const token = linkToken();
    expect(token.length).toBeGreaterThan(20);
    await resetPassword(token, "newpassword");
    await expect(resetPassword(token, "again12345")).rejects.toThrow(/expired or was already used/);
    expect(await customerForSession(old)).toBeNull();
    expect((await signInWithPassword("r@x.test", "newpassword")).id).toBe(c.id);
    await requestPasswordReset("nobody@x.test"); // no error, nothing sent
    expect(sent.filter((t) => t.includes("/account/reset"))).toHaveLength(1);
  });

  it("shows email-matched orders only after the email is confirmed", async () => {
    const c = await signUp({ email: "buyer@x.test", password: "longenough" });
    const base = { shippingCountry: "CA", currency: "cad", subtotalCents: 1000, totalCents: 1000 };
    await db.insert(schema.orders).values([
      { ...base, token: "t-guest-0000001", email: "Buyer@x.test", paymentStatus: "paid" },
      { ...base, token: "t-mine-00000001", customerId: c.id, paymentStatus: "paid" },
      { ...base, token: "t-unpaid-000001", customerId: c.id },
      { ...base, token: "t-other-0000001", email: "other@x.test", paymentStatus: "paid" },
    ]);
    expect((await ordersForCustomer(c)).map((o) => o.token)).toEqual(["t-mine-00000001"]);
    expect(await verifyEmail(linkToken())).not.toBeNull();
    const verified = (await db.query.customers.findFirst({ where: (t, { eq }) => eq(t.id, c.id) }))!;
    expect((await ordersForCustomer(verified)).map((o) => o.token).sort()).toEqual(["t-guest-0000001", "t-mine-00000001"]);
  });

  it("Google sign-in creates a verified account and links an existing one by email", async () => {
    const g = await signInWithGoogle({ sub: "g-1", email: "G@x.test", name: "Gee" });
    expect(g.email).toBe("g@x.test");
    expect(g.emailVerifiedAt).toBeTruthy();
    expect((await signInWithGoogle({ sub: "g-1", email: "g@x.test" })).id).toBe(g.id);
    const p = await signUp({ email: "p@x.test", password: "longenough" });
    const linked = await signInWithGoogle({ sub: "g-2", email: "p@x.test" });
    expect(linked.id).toBe(p.id);
    expect(linked.googleSub).toBe("g-2");
  });
});

describe("Google ID token checks", () => {
  const make = (claims: object) => `x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.sig`;
  const good = { iss: "https://accounts.google.com", aud: "cid", exp: 2e9, sub: "1", email: "a@x.test", email_verified: true };
  it("accepts a valid token and rejects wrong audience, expiry or unverified email", () => {
    expect(parseGoogleIdToken(make(good), "cid", 1e12).email).toBe("a@x.test");
    expect(() => parseGoogleIdToken(make({ ...good, aud: "other" }), "cid", 1e12)).toThrow();
    expect(() => parseGoogleIdToken(make({ ...good, exp: 1 }), "cid", 1e12)).toThrow();
    expect(() => parseGoogleIdToken(make({ ...good, email_verified: false }), "cid", 1e12)).toThrow();
    expect(() => parseGoogleIdToken(make({ ...good, iss: "evil" }), "cid", 1e12)).toThrow();
  });
});
