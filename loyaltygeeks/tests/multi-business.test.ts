import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (jar.has(k) ? { value: jar.get(k)! } : undefined),
    set: (k: string, v: string) => void jar.set(k, v),
    delete: (k: string) => void jar.delete(k),
  }),
}));

import { POST as sync } from "@/app/api/scanner/sync/route";
import { createSession, getAuth, setCurrentBusiness, verifyPassword } from "@/lib/auth";
import { upsertCustomer } from "@/server/customers";
import { createBusiness } from "@/server/onboarding";
import { adminCreateBusiness, deleteBusiness } from "@/server/platform";
import { sellGiftCard } from "@/server/staff";
import { addMember, findCardBusiness, listMyBusinesses } from "@/server/team";

const email = () => `multi-${randomUUID()}@test.dev`;
const made: string[] = [];
async function business(name: string) {
  const b = await createBusiness({ businessName: name, locationName: "Main", ownerName: `${name} Owner`, email: email(), password: "password-1" });
  made.push(b.org.id);
  return b;
}
const member = (orgId: string, e: string, role: "owner" | "manager" | "staff" = "staff", locationId: string | null = null) =>
  addMember({ orgId, email: e, name: "Sam", password: "", role, locationId });

let a: Awaited<ReturnType<typeof business>>;
let b: Awaited<ReturnType<typeof business>>;
let c: Awaited<ReturnType<typeof business>>;

beforeEach(async () => {
  jar.clear();
  [a, b, c] = [await business("Alpha"), await business("Beta"), await business("Gamma")];
});
afterAll(async () => {
  await db.delete(schema.organizations).where(inArray(schema.organizations.id, made));
  await db.delete(schema.users).where(inArray(schema.users.name, ["Alpha Owner", "Beta Owner", "Gamma Owner", "Sam"]));
});

describe("one login, several businesses", () => {
  it("adds someone who already has a login, keeping their password", async () => {
    expect(await member(b.org.id, a.user.email.toUpperCase(), "manager")).toEqual({ isNew: false });
    const [u] = await db.select().from(schema.users).where(eq(schema.users.id, a.user.id));
    expect(await verifyPassword("password-1", u.passwordHash)).toBe(true);
    expect(u.name).toBe("Alpha Owner");
    expect((await listMyBusinesses(a.user.id)).map((x) => [x.name, x.role])).toEqual([["Alpha", "owner"], ["Beta", "manager"]]);
    await expect(member(b.org.id, a.user.email)).rejects.toThrow(/already on your team/);
  });

  it("needs a password only for new people, and a location of this business", async () => {
    await expect(member(b.org.id, email())).rejects.toThrow(/8\+ characters/);
    await expect(member(b.org.id, a.user.email, "staff", a.loc.id)).rejects.toThrow(/one of your locations/);
    expect(await addMember({ orgId: b.org.id, email: email(), name: "Sam", password: "password-2", role: "staff", locationId: b.loc.id })).toEqual({ isNew: true });
  });

  it("works in the picked business with that business's role, never one they aren't in", async () => {
    await member(b.org.id, a.user.email, "staff", b.loc.id);
    await createSession(a.user.id);
    expect(await getAuth()).toMatchObject({ org: { id: a.org.id }, role: "owner", locationScope: null });

    await setCurrentBusiness(b.org.id);
    expect(await getAuth()).toMatchObject({ org: { id: b.org.id }, role: "staff", locationScope: b.loc.id });

    for (const forged of [c.org.id, "not-an-id", "' or 1=1 --"]) {
      await setCurrentBusiness(forged);
      expect((await getAuth())?.org.id).toBe(a.org.id);
    }
    expect(await getAuth(c.org.id)).toBeNull();

    // Taken off the picked business: back to their own.
    await setCurrentBusiness(b.org.id);
    await db.delete(schema.memberships).where(and(eq(schema.memberships.userId, a.user.id), eq(schema.memberships.orgId, b.org.id)));
    expect((await getAuth())?.org.id).toBe(a.org.id);
  });

  it("points to the right business for a card, only among the person's own", async () => {
    await member(b.org.id, a.user.email);
    const mine = await db.transaction((tx) => upsertCustomer(tx, b.org.id, { phone: "6045550111" }));
    const strangers = await db.transaction((tx) => upsertCustomer(tx, c.org.id, { phone: "6045550111" }));
    const gift = await sellGiftCard({ orgId: b.org.id, userId: b.user.id, locationId: b.loc.id, currency: "usd" }, { amountCents: 2000, customerId: null });
    const find = (card: Parameters<typeof findCardBusiness>[2]) => findCardBusiness(a.user.id, a.org.id, card).then((x) => x?.name ?? null);
    expect(await find({ customerId: mine!.id })).toBe("Beta");
    expect(await find({ member: mine!.id.slice(0, 8) })).toBe("Beta");
    expect(await find({ giftCode: gift.code })).toBe("Beta");
    expect(await find({ customerId: strangers!.id })).toBeNull();
    expect(await find({ customerId: "nope" })).toBeNull();
  });

  it("syncs an offline scan to the business and branch it was made in", async () => {
    await member(b.org.id, a.user.email);
    const [second] = await db.insert(schema.locations).values({ orgId: b.org.id, name: "Second", slug: "second" }).returning();
    const cust = await db.transaction((tx) => upsertCustomer(tx, b.org.id, { phone: "6045550122" }));
    await createSession(a.user.id);
    await setCurrentBusiness(a.org.id);
    const send = (body: object) =>
      sync(new Request("http://x/api/scanner/sync", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
    const scan = { clientRef: randomUUID(), kind: "purchase", customerId: cust!.id, amountCents: 1000, at: new Date().toISOString() };

    expect((await send({ ...scan, orgId: b.org.id, locationId: second.id })).status).toBe(200);
    const [log] = await db.select().from(schema.staffActions).where(eq(schema.staffActions.customerId, cust!.id));
    expect(log).toMatchObject({ orgId: b.org.id, locationId: second.id, userId: a.user.id });
    expect((await send({ ...scan, clientRef: randomUUID(), orgId: c.org.id })).status).toBe(403);
    // Saved by an older page: uses the business the phone is in, where this card doesn't exist.
    expect((await send({ ...scan, clientRef: randomUUID() })).status).toBe(422);
  });

  it("lets an existing login own a new business, and deletes one of several safely", async () => {
    const r = await adminCreateBusiness({ businessName: "Delta", locationName: "Main", ownerName: "Ignored", email: a.user.email, trialDays: 14 });
    made.push(r.org.id);
    expect(r.token).toBeNull();
    expect((await listMyBusinesses(a.user.id)).map((x) => x.name)).toEqual(["Alpha", "Delta"]);

    // Allowed: they still have Alpha. Their login stays. Alpha is then their only one.
    expect(await deleteBusiness(r.org.id, "Delta", a.user.email)).toEqual({ name: "Delta" });
    await expect(deleteBusiness(a.org.id, "Alpha", a.user.email)).rejects.toThrow(/Your own login/);
    await expect(createBusiness({ businessName: "X", locationName: "Main", ownerName: "X", email: a.user.email, password: "password-3" })).rejects.toThrow(/already exists/);
  });

  it("lets a platform admin work in any business, and nobody else", async () => {
    const admin = a.user.email;
    process.env.PLATFORM_ADMIN_EMAILS = admin;
    try {
      await createSession(a.user.id);
      await setCurrentBusiness(b.org.id);
      expect(await getAuth()).toMatchObject({ org: { id: b.org.id }, role: "owner", locationScope: null, isAdmin: true, viaAdmin: true, user: { id: a.user.id } });
      expect(await getAuth(c.org.id)).toMatchObject({ org: { id: c.org.id }, viaAdmin: true });
      // Their own business is still just theirs.
      await setCurrentBusiness(a.org.id);
      expect(await getAuth()).toMatchObject({ org: { id: a.org.id }, viaAdmin: false });

      // A deleted business can't be opened, and they land back in their own.
      await setCurrentBusiness(b.org.id);
      await deleteBusiness(b.org.id, "delete", admin);
      expect(await getAuth()).toMatchObject({ org: { id: a.org.id }, viaAdmin: false });

      // The moment they stop being an admin, the access is gone.
      await setCurrentBusiness(c.org.id);
      process.env.PLATFORM_ADMIN_EMAILS = "";
      expect(await getAuth()).toMatchObject({ org: { id: a.org.id }, isAdmin: false, viaAdmin: false });
      expect(await getAuth(c.org.id)).toBeNull();
    } finally {
      process.env.PLATFORM_ADMIN_EMAILS = "";
    }
  });

  it("signs out the team of a deleted business", async () => {
    await createSession(b.user.id);
    expect((await getAuth())?.org.id).toBe(b.org.id);
    await deleteBusiness(b.org.id, "delete", a.user.email);
    expect(await getAuth()).toBeNull();
    expect(await db.select().from(schema.sessions).where(eq(schema.sessions.userId, b.user.id))).toHaveLength(0);
  });
});
