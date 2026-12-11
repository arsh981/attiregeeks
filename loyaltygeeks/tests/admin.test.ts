import { afterAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { createBusiness } from "@/server/onboarding";
import { placeOrder } from "@/server/orders";
import { deleteStore, getPlatformStats, getStore, listStores } from "@/server/admin";
import { checkSuperAdminPassword, isSuperAdminEmail } from "@/lib/auth";

const tag = randomUUID().slice(0, 8);
const ownerEmail = `owner-${tag}@example.com`;

afterAll(async () => {
  await db.delete(schema.organizations).where(eq(schema.organizations.name, `Admin Test ${tag}`));
  await db.delete(schema.users).where(eq(schema.users.email, ownerEmail));
});

describe("super admin", () => {
  it("lists every business with owner and totals, and can delete one", async () => {
    const before = await getPlatformStats();
    const { org, loc } = await createBusiness({
      businessName: `Admin Test ${tag}`,
      locationName: "Main",
      ownerName: "Olive Owner",
      email: ownerEmail,
      password: "password123",
    });
    const [item] = await db.insert(schema.menuItems).values({ orgId: org.id, name: "Wings", priceCents: 1200 }).returning();
    await placeOrder({ orgId: org.id, locationId: loc.id, channel: "online", items: [{ menuItemId: item.id, quantity: 2 }], customer: { name: "Pat", phone: "604-555-0199" } });

    const after = await getPlatformStats();
    expect(after.stores).toBe(before.stores + 1);
    expect(after.orders).toBe(before.orders + 1);
    expect(after.salesCents).toBe(before.salesCents + 2400);

    const [row] = await listStores(tag);
    expect(row.name).toBe(`Admin Test ${tag}`);
    expect(row.ownerEmail).toBe(ownerEmail);
    expect(row.ownerName).toBe("Olive Owner");
    expect(row).toMatchObject({ locations: 1, customers: 1, orders: 1, salesCents: 2400 });
    expect((await listStores(ownerEmail.toUpperCase())).map((s) => s.id)).toEqual([org.id]);
    expect(await listStores(`nothing-${tag}`)).toEqual([]);

    expect((await getStore(org.id))?.id).toBe(org.id);
    expect(await getStore("not-a-uuid")).toBeNull();

    await deleteStore(org.id);
    expect(await getStore(org.id)).toBeNull();
    expect(await db.select().from(schema.orders).where(eq(schema.orders.orgId, org.id))).toEqual([]);
  });

  it("only accepts the configured admin email and password", () => {
    process.env.SUPER_ADMIN_EMAIL = "Boss@Example.com";
    process.env.SUPER_ADMIN_PASSWORD = "correct horse";
    expect(isSuperAdminEmail("boss@example.com ")).toBe(true);
    expect(isSuperAdminEmail("someone@example.com")).toBe(false);
    expect(checkSuperAdminPassword("correct horse")).toBe(true);
    expect(checkSuperAdminPassword("wrong")).toBe(false);
    process.env.SUPER_ADMIN_PASSWORD = "short";
    expect(checkSuperAdminPassword("short")).toBe(false);
    delete process.env.SUPER_ADMIN_EMAIL;
    expect(isSuperAdminEmail("boss@example.com")).toBe(false);
  });
});
