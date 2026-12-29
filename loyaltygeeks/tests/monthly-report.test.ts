import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { joinRewards } from "@/app/s/[org]/join/actions";
import { importCustomers } from "@/server/customer-import";
import { getFeatures, setFeatureEnabled } from "@/server/features";
import { setTransportForTests } from "@/server/messaging";
import { monthlyReport, sendDueMonthlyReports } from "@/server/monthly-report";
import { recordInStoreSale } from "@/server/orders";
import { currentMonth, shiftMonth } from "@/server/rewards-fund";

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));

let org: typeof schema.organizations.$inferSelect;
let a: typeof schema.locations.$inferSelect;
let b: typeof schema.locations.$inferSelect;

beforeEach(async () => {
  [org] = await db.insert(schema.organizations).values({ name: "Chain", slug: `m-${randomUUID()}`, plan: "active" }).returning();
  [a] = await db.insert(schema.locations).values({ orgId: org.id, name: "Alpha", slug: "alpha" }).returning();
  [b] = await db.insert(schema.locations).values({ orgId: org.id, name: "Beta", slug: "beta", isFranchise: true }).returning();
});

const join = async (phone: string, store?: string) => {
  const fd = new FormData();
  fd.set("orgSlug", org.slug);
  fd.set("name", "Pat");
  fd.set("phone", phone);
  if (store) fd.set("store", store);
  try {
    return await joinRewards({}, fd);
  } catch (e) {
    expect((e as Error).message).toMatch(/^redirect:/);
    const [c] = await db.select().from(schema.customers).where(and(eq(schema.customers.orgId, org.id), eq(schema.customers.phone, `+1${phone}`)));
    return c!;
  }
};
const newMembers = (rows: { name: string | null; newMembers: number }[]) => Object.fromEntries(rows.map((r) => [r.name ?? "none", r.newMembers]));

describe("sign-up links per store", () => {
  it("records the store, and still works for the business-wide link and a link that's wrong", async () => {
    expect(await join("6045550101", "beta")).toMatchObject({ homeLocationId: b.id });
    expect(await join("6045550102")).toMatchObject({ homeLocationId: null });
    expect(await join("6045550103", "gone")).toMatchObject({ homeLocationId: null });
    expect(newMembers(await monthlyReport(org.id, await currentMonth()))).toEqual({ Alpha: 0, Beta: 1, none: 2 });
  });

  it("never uses another business's store", async () => {
    const [other] = await db.insert(schema.organizations).values({ name: "Other", slug: `m-${randomUUID()}` }).returning();
    await db.insert(schema.locations).values({ orgId: other.id, name: "Gamma", slug: "gamma" });
    expect(await join("6045550101", "gamma")).toMatchObject({ homeLocationId: null });
  });

  it("joining again at another store keeps one member, at the first store, with points that work at both", async () => {
    const c = (await join("6045550101", "alpha")) as typeof schema.customers.$inferSelect;
    expect(await join("6045550101", "beta")).toEqual({ sent: "none" });
    await recordInStoreSale({ orgId: org.id, locationId: a.id, amountCents: 10_00, customer: { id: c.id } });
    await recordInStoreSale({ orgId: org.id, locationId: b.id, amountCents: 10_00, customer: { id: c.id } });
    const all = await db.select().from(schema.customers).where(eq(schema.customers.orgId, org.id));
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ homeLocationId: a.id, pointsBalance: 200 });
  });
});

describe("monthly report", () => {
  it("leaves out imported members, and shows a store login only its own store", async () => {
    await join("6045550101", "alpha");
    await join("6045550102");
    await importCustomers(org.id, [{ name: "Old", phone: "6045550109", email: null, birthday: null, points: 50, optIn: false }] as never, { homeLocationId: a.id });
    const [c] = await db.select().from(schema.customers).where(eq(schema.customers.orgId, org.id));
    await recordInStoreSale({ orgId: org.id, locationId: b.id, amountCents: 25_00, customer: { id: c.id } });
    const month = await currentMonth();
    expect(newMembers(await monthlyReport(org.id, month))).toEqual({ Alpha: 1, Beta: 0, none: 1 });
    const mine = await monthlyReport(org.id, month, b.id);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ name: "Beta", sales: 1, salesCents: 2500, pointsGiven: 250 });
    expect((await monthlyReport(org.id, shiftMonth(month, -1))).map((r) => [r.newMembers, r.sales])).toEqual([[0, 0], [0, 0]]);
  });
});

describe("monthly report email", () => {
  let mail: { to: string; subject: string; text: string }[];
  let failFor = "";
  const mine = () => mail.filter((m) => m.subject.startsWith("Chain:"));
  const jan = (day: string) => new Date(`2027-01-${day}T17:00:00Z`);
  const member = async (name: string, role: "owner" | "manager" | "staff", locationId: string | null = null) => {
    const email = `${name}-${randomUUID()}@demo.test`;
    const [u] = await db.insert(schema.users).values({ email, name, passwordHash: "x" }).returning();
    await db.insert(schema.memberships).values({ orgId: org.id, userId: u.id, role, locationId });
    return email;
  };

  beforeEach(async () => {
    // Other tests' businesses share this database.
    await db.update(schema.loyaltyFeatures).set({ enabled: false }).where(eq(schema.loyaltyFeatures.key, "monthly_report"));
    mail = [];
    failFor = "";
    setTransportForTests({
      email: async (m) => {
        if (m.to === failFor) return { ok: false, error: "down" };
        mail.push(m);
        return { ok: true, providerId: "x" };
      },
    });
  });
  afterEach(() => setTransportForTests(null));

  it("sends nothing until it's switched on", async () => {
    await member("owner", "owner");
    await sendDueMonthlyReports(jan("01"));
    expect(mail).toEqual([]);
  });

  it("goes once to owners and managers, with only their own store for one-store logins", async () => {
    const owner = await member("owner", "owner");
    const beta = await member("beta", "manager", b.id);
    await member("till", "staff", a.id);
    await setFeatureEnabled(org.id, "monthly_report", true);
    // Midnight on the 1st in London is still December in Vancouver.
    expect(await sendDueMonthlyReports(new Date("2027-01-01T02:00:00Z"))).toBe(0);
    expect(await sendDueMonthlyReports(jan("01"))).toBe(2);
    expect(mine().map((m) => m.to).sort()).toEqual([owner, beta].sort());
    const text = (to: string) => mine().find((m) => m.to === to)!.text;
    expect(mine()[0]!.subject).toBe("Chain: December 2026 report");
    expect(text(owner)).toContain("Alpha");
    expect(text(beta)).toContain("Beta");
    expect(text(beta)).not.toContain("Alpha");
    expect(await sendDueMonthlyReports(jan("02"))).toBe(0);
  });

  it("tries again the next day for an email that failed, but not after the 5th", async () => {
    const owner = await member("owner", "owner");
    const beta = await member("beta", "manager", b.id);
    await setFeatureEnabled(org.id, "monthly_report", true);
    failFor = beta;
    expect(await sendDueMonthlyReports(jan("01"))).toBe(1);
    expect(await sendDueMonthlyReports(jan("06"))).toBe(0);
    failFor = "";
    expect(await sendDueMonthlyReports(jan("02"))).toBe(1);
    expect(mine().map((m) => m.to)).toEqual([owner, beta]);
    expect((await getFeatures(org.id)).monthly_report.config.month).toBe("2026-12");
  });
});
