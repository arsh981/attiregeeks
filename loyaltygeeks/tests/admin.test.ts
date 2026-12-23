import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { verifyPassword } from "@/lib/auth-hash";
import { runAutomation } from "@/server/automations";
import { placeOrder } from "@/server/orders";
import {
  addPlatformAdmin,
  adminCreateBusiness,
  adminSetupLink,
  deleteBusiness,
  listPlatformAdmins,
  removePlatformAdmin,
  listDeletedBusinesses,
  onlyDeletedBusinesses,
  purgeDeletedBusinesses,
  restoreBusiness,
  createSetupLink,
  extendTrial,
  findSetupToken,
  isPlatformAdmin,
  listBusinesses,
  orgHasAccess,
  redeemSetupToken,
  setFullAccess,
  setSuspended,
  setTrialEnd,
} from "@/server/platform";

const email = () => `owner-${randomUUID()}@test.dev`;

describe("platform admin", () => {
  it("recognises admins from PLATFORM_ADMIN_EMAILS, case-insensitively", async () => {
    process.env.PLATFORM_ADMIN_EMAILS = " Boss@Example.com , other@example.com";
    expect(await isPlatformAdmin("boss@example.com")).toBe(true);
    expect(await isPlatformAdmin("nobody@example.com")).toBe(false);
    process.env.PLATFORM_ADMIN_EMAILS = "";
    expect(await isPlatformAdmin("boss@example.com")).toBe(false);
  });

  it("adds a brand-new admin with a setup link, lists them, and removes them", async () => {
    process.env.PLATFORM_ADMIN_EMAILS = "boss@example.com";
    const e = email();
    await expect(addPlatformAdmin({ name: "", email: e, addedBy: "boss@example.com" })).rejects.toThrow(/name/);
    const r = await addPlatformAdmin({ name: "Nia", email: e.toUpperCase(), addedBy: "Boss@Example.com" });
    expect(r.email).toBe(e);
    expect(r.token).toBeTruthy();
    expect((await findSetupToken(r.token!))?.email).toBe(e);
    expect(await isPlatformAdmin(e)).toBe(true);
    await expect(addPlatformAdmin({ name: "Nia", email: e, addedBy: "boss@example.com" })).rejects.toThrow(/already an admin/);

    // Their own workspace has full access so they can always sign in.
    const [m] = await db.select().from(schema.memberships).innerJoin(schema.users, eq(schema.users.id, schema.memberships.userId)).where(eq(schema.users.email, e));
    expect(await orgHasAccess(m.memberships.orgId)).toBe(true);

    const list = await listPlatformAdmins();
    expect(list.find((a) => a.email === "boss@example.com")?.fromEnv).toBe(true);
    const row = list.find((a) => a.email === e)!;
    expect(row).toMatchObject({ name: "Nia", fromEnv: false, addedBy: "boss@example.com", hasLogin: true });

    await expect(removePlatformAdmin(e, e)).rejects.toThrow(/yourself/);
    await expect(removePlatformAdmin("boss@example.com", e)).rejects.toThrow(/PLATFORM_ADMIN_EMAILS/);
    await removePlatformAdmin(e, "boss@example.com");
    expect(await isPlatformAdmin(e)).toBe(false);
    await expect(removePlatformAdmin(e, "boss@example.com")).rejects.toThrow(/isn't an admin/);
    process.env.PLATFORM_ADMIN_EMAILS = "";
  });

  it("keeps working with env admins only if the platform_admins migration hasn't run", async () => {
    process.env.PLATFORM_ADMIN_EMAILS = "boss@example.com";
    await db.execute(sql`alter table platform_admins rename to platform_admins_hidden`);
    try {
      expect(await isPlatformAdmin("someone@example.com")).toBe(false);
      expect(await isPlatformAdmin("boss@example.com")).toBe(true);
      expect((await listPlatformAdmins()).map((a) => a.email)).toEqual(["boss@example.com"]);
    } finally {
      await db.execute(sql`alter table platform_admins_hidden rename to platform_admins`);
      process.env.PLATFORM_ADMIN_EMAILS = "";
    }
  });

  it("deletes a business with its data and its team's logins, after the name is typed", async () => {
    const b = await adminCreateBusiness({ businessName: "Gone Cafe", locationName: "Main", ownerName: "Gil", email: email(), trialDays: 14 });
    await db.insert(schema.customers).values({ orgId: b.org.id, name: "Cus", email: "cus@test.dev" });
    // A manager who also works at another business keeps their login.
    const other = await adminCreateBusiness({ businessName: "Stay Cafe", locationName: "Main", ownerName: "Sam", email: email(), trialDays: 14 });
    await db.insert(schema.memberships).values({ userId: other.user.id, orgId: b.org.id, role: "manager" });

    await expect(deleteBusiness(b.org.id, "Gone", "boss@example.com")).rejects.toThrow(/Type DELETE/);
    expect(await deleteBusiness(b.org.id, "  gone cafe ", "boss@example.com")).toEqual({ name: "Gone Cafe" });
    // Off right away, but nothing is lost yet.
    expect(await listBusinesses(b.org.id)).toEqual([]);
    expect(await orgHasAccess(b.org.id)).toBe(false);
    expect(await onlyDeletedBusinesses(b.user.id)).toBe(true);
    expect(await onlyDeletedBusinesses(other.user.id)).toBe(false);
    expect((await listDeletedBusinesses()).find((d) => d.id === b.org.id)).toMatchObject({ name: "Gone Cafe", customers: 1, deletedBy: "boss@example.com" });
    expect(await runAutomation(b.org.id, "win_back", { force: true })).toBe(0);
    await expect(deleteBusiness(b.org.id, "delete", "boss@example.com")).rejects.toThrow(/no longer exists/);

    expect(await restoreBusiness(b.org.id)).toEqual({ name: "Gone Cafe" });
    expect(await orgHasAccess(b.org.id)).toBe(true);
    expect(await onlyDeletedBusinesses(b.user.id)).toBe(false);
    expect((await listBusinesses(b.org.id))[0]).toMatchObject({ customers: 1, ownerEmail: b.user.email });
    await expect(restoreBusiness(b.org.id)).rejects.toThrow(/can't be restored/);

    // Kept for the whole month, then erased.
    await deleteBusiness(b.org.id, "delete", "boss@example.com");
    const age = (ago: string) => db.update(schema.organizations).set({ deletedAt: sql`now() - ${ago}::interval` }).where(eq(schema.organizations.id, b.org.id));
    await age("1 month -1 hour");
    await purgeDeletedBusinesses();
    expect(await db.select().from(schema.customers).where(eq(schema.customers.orgId, b.org.id))).toHaveLength(1);
    await age("1 month 1 hour");
    await expect(restoreBusiness(b.org.id)).rejects.toThrow(/can't be restored/);
    await purgeDeletedBusinesses();
    expect(await db.select().from(schema.organizations).where(eq(schema.organizations.id, b.org.id))).toHaveLength(0);
    expect(await db.select().from(schema.customers).where(eq(schema.customers.orgId, b.org.id))).toHaveLength(0);
    expect(await db.select().from(schema.users).where(eq(schema.users.id, b.user.id))).toHaveLength(0);
    expect(await db.select().from(schema.users).where(eq(schema.users.id, other.user.id))).toHaveLength(1);
    await expect(deleteBusiness(b.org.id, "Gone Cafe", "boss@example.com")).rejects.toThrow(/no longer exists/);
  });

  it("won't delete your own or a permanent admin's business, or a live paid plan it can't cancel", async () => {
    process.env.PLATFORM_ADMIN_EMAILS = "";
    const a = await adminCreateBusiness({ businessName: "Admin Home", locationName: "Main", ownerName: "Ada", email: email(), trialDays: null });
    await expect(deleteBusiness(a.org.id, "Admin Home", a.user.email)).rejects.toThrow(/Your own login/);
    process.env.PLATFORM_ADMIN_EMAILS = a.user.email;
    await expect(deleteBusiness(a.org.id, "Admin Home", "boss@example.com")).rejects.toThrow(/permanent admin/);
    process.env.PLATFORM_ADMIN_EMAILS = "";

    // An admin added on /admin can be deleted along with their workspace.
    const added = await addPlatformAdmin({ name: "Kay", email: email(), addedBy: "boss@example.com" });
    const [m] = await db.select().from(schema.memberships).innerJoin(schema.users, eq(schema.users.id, schema.memberships.userId)).where(eq(schema.users.email, added.email));
    const [ws] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, m.memberships.orgId));
    await deleteBusiness(ws.id, ws.name, "boss@example.com");
    expect(await isPlatformAdmin(added.email)).toBe(false);

    const p = await adminCreateBusiness({ businessName: "Paying Cafe", locationName: "Main", ownerName: "Pat", email: email(), trialDays: null });
    await db.update(schema.organizations).set({ stripeSubscriptionId: "sub_123", subscriptionStatus: "active" }).where(eq(schema.organizations.id, p.org.id));
    await expect(deleteBusiness(p.org.id, "Paying Cafe", "boss@example.com")).rejects.toThrow(/paid plan/);
    await db.update(schema.organizations).set({ subscriptionStatus: "canceled" }).where(eq(schema.organizations.id, p.org.id));
    expect((await deleteBusiness(p.org.id, "delete", "boss@example.com")).name).toBe("Paying Cafe");
  });

  it("makes an existing business owner an admin without a new login", async () => {
    const b = await adminCreateBusiness({ businessName: "Owner Admin", locationName: "Main", ownerName: "Oz", email: email(), trialDays: 14 });
    const r = await addPlatformAdmin({ name: "", email: b.user.email, addedBy: "boss@example.com" });
    expect(r.token).toBeNull();
    expect(await isPlatformAdmin(b.user.email)).toBe(true);
    expect(await adminSetupLink(b.user.email)).toBeTruthy();
    await expect(adminSetupLink("nobody@example.com")).rejects.toThrow(/isn't an admin/);
  });

  it("creates a business on a trial with a one-time setup link", async () => {
    const e = email();
    const r = await adminCreateBusiness({ businessName: "Trial Cafe", locationName: "Main", ownerName: "Tia", email: e, trialDays: 30 });
    expect(await orgHasAccess(r.org.id)).toBe(true);
    const row = (await listBusinesses()).find((b) => b.id === r.org.id)!;
    expect(row.plan).toBe("trial");
    expect(row.daysLeft).toBe(30);
    expect(row.ownerEmail).toBe(e);

    expect((await findSetupToken(r.token!))?.email).toBe(e);
    await expect(redeemSetupToken(r.token!, "short")).rejects.toThrow(/8 characters/);
    const userId = await redeemSetupToken(r.token!, "a-good-password");
    const [u] = await db.select().from(schema.users).where(eq(schema.users.id, userId));
    expect(await verifyPassword("a-good-password", u.passwordHash)).toBe(true);
    // A link works once.
    expect(await findSetupToken(r.token!)).toBeNull();
    await expect(redeemSetupToken(r.token!, "another-password")).rejects.toThrow(/expired or was already used/);
  });

  it("rejects expired setup links", async () => {
    const r = await adminCreateBusiness({ businessName: "Old Link", locationName: "Main", ownerName: "Ola", email: email(), trialDays: null });
    const token = await createSetupLink(r.user.id);
    await db.update(schema.setupTokens).set({ expiresAt: sql`now() - interval '1 minute'` });
    expect(await findSetupToken(token)).toBeNull();
  });

  it("blocks access when a trial ends or the business is paused, and restores it", async () => {
    const r = await adminCreateBusiness({ businessName: "Ending Cafe", locationName: "Main", ownerName: "Eve", email: email(), trialDays: 7 });
    const [item] = await db.insert(schema.menuItems).values({ orgId: r.org.id, name: "Tea", priceCents: 300 }).returning();
    const order = () =>
      placeOrder({
        orgId: r.org.id,
        locationId: r.loc.id,
        channel: "online",
        items: [{ menuItemId: item.id, quantity: 1 }],
        customer: { name: "Guest", phone: "6045550100" },
        paymentMethod: "pay_at_pickup",
      });

    await setTrialEnd(r.org.id, 0);
    expect(await orgHasAccess(r.org.id)).toBe(false);
    await expect(order()).rejects.toThrow(/isn't taking online orders/);

    await extendTrial(r.org.id, 14);
    expect(await orgHasAccess(r.org.id)).toBe(true);
    expect((await listBusinesses()).find((b) => b.id === r.org.id)!.daysLeft).toBe(14);
    await expect(order()).resolves.toBeTruthy();

    // Extending again adds to the time left.
    await extendTrial(r.org.id, 7);
    expect((await listBusinesses()).find((b) => b.id === r.org.id)!.daysLeft).toBe(21);

    await setSuspended(r.org.id, true);
    expect(await orgHasAccess(r.org.id)).toBe(false);
    await setSuspended(r.org.id, false);
    await setTrialEnd(r.org.id, 0);
    await setFullAccess(r.org.id);
    expect(await orgHasAccess(r.org.id)).toBe(true);
    await expect(extendTrial(r.org.id, 0)).rejects.toThrow();
  });

  it("gives a second business to the same login instead of making another account", async () => {
    const e = email();
    await adminCreateBusiness({ businessName: "One", locationName: "Main", ownerName: "A", email: e, trialDays: 7 });
    // Same email: the business is added to that login, so there's no setup link to send.
    const two = await adminCreateBusiness({ businessName: "Two", locationName: "Main", ownerName: "B", email: e, trialDays: 14 });
    expect(two.token).toBeNull();
    expect(two.user.name).toBe("A");
  });
});
