import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { verifyPassword } from "@/lib/auth-hash";
import { placeOrder } from "@/server/orders";
import {
  adminCreateBusiness,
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
  it("recognises admins from PLATFORM_ADMIN_EMAILS, case-insensitively", () => {
    process.env.PLATFORM_ADMIN_EMAILS = " Boss@Example.com , other@example.com";
    expect(isPlatformAdmin("boss@example.com")).toBe(true);
    expect(isPlatformAdmin("nobody@example.com")).toBe(false);
    process.env.PLATFORM_ADMIN_EMAILS = "";
    expect(isPlatformAdmin("boss@example.com")).toBe(false);
  });

  it("creates a business on a trial with a one-time setup link", async () => {
    const e = email();
    const r = await adminCreateBusiness({ businessName: "Trial Cafe", locationName: "Main", ownerName: "Tia", email: e, trialDays: 30 });
    expect(await orgHasAccess(r.org.id)).toBe(true);
    const row = (await listBusinesses()).find((b) => b.id === r.org.id)!;
    expect(row.plan).toBe("trial");
    expect(row.daysLeft).toBe(30);
    expect(row.ownerEmail).toBe(e);

    expect((await findSetupToken(r.token))?.email).toBe(e);
    await expect(redeemSetupToken(r.token, "short")).rejects.toThrow(/8 characters/);
    const userId = await redeemSetupToken(r.token, "a-good-password");
    const [u] = await db.select().from(schema.users).where(eq(schema.users.id, userId));
    expect(await verifyPassword("a-good-password", u.passwordHash)).toBe(true);
    // A link works once.
    expect(await findSetupToken(r.token)).toBeNull();
    await expect(redeemSetupToken(r.token, "another-password")).rejects.toThrow(/expired or was already used/);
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

  it("refuses a second account with the same email", async () => {
    const e = email();
    await adminCreateBusiness({ businessName: "One", locationName: "Main", ownerName: "A", email: e, trialDays: 7 });
    await expect(adminCreateBusiness({ businessName: "Two", locationName: "Main", ownerName: "B", email: e, trialDays: 7 })).rejects.toThrow(
      /already exists/,
    );
  });
});
