import { describe, expect, it, beforeAll, afterEach, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { createBusiness } from "@/server/onboarding";
import { applySubscription } from "@/server/billing";
import { applyCloverOrder, handleCloverScan, openPendingGrant, openToken, saveCloverConnection, sealPendingGrant, sealToken, type CloverGrant } from "@/server/clover";
import { upsertCustomer } from "@/server/customers";
import { cloverHosts, cloverOrderPoints, earnableCents, parseCardScan, parseCloverWebhook, safeEqual } from "@/lib/clover";

describe("clover helpers", () => {
  it("parses webhook bodies", () => {
    const ev = parseCloverWebhook({
      appId: "APP",
      merchants: { M1: [{ objectId: "P:PAY1", type: "CREATE", ts: 1 }, { objectId: "O:ORD1", type: "UPDATE" }, { objectId: "bad" }] },
    });
    expect(ev).toEqual([
      { merchantId: "M1", kind: "P", id: "PAY1", type: "CREATE", ts: 1 },
      { merchantId: "M1", kind: "O", id: "ORD1", type: "UPDATE", ts: null },
    ]);
    expect(parseCloverWebhook({ verificationCode: "x" })).toEqual([]);
  });

  it("counts paid money before tax, minus refunds", () => {
    expect(earnableCents([{ amount: 1100, taxAmount: 100, result: "SUCCESS" }, { amount: 500, result: "FAIL" }], [])).toBe(1000);
    expect(earnableCents([{ amount: 1100, taxAmount: 100, result: "SUCCESS" }], [{ amount: 550, taxAmount: 50 }])).toBe(500);
    expect(earnableCents([], [{ amount: 100 }])).toBe(0);
  });

  it("applies points rate and tier bonus", () => {
    expect(cloverOrderPoints(1234, 10, 0)).toBe(123);
    expect(cloverOrderPoints(1000, 10, 25)).toBe(125);
    expect(cloverOrderPoints(0, 10, 25)).toBe(0);
  });

  it("picks hosts", () => {
    expect(cloverHosts("sandbox").api).toBe("https://apisandbox.dev.clover.com");
    expect(cloverHosts("production", "na")).toEqual({ web: "https://www.clover.com", api: "https://api.clover.com" });
    expect(cloverHosts("production", "eu").api).toBe("https://api.eu.clover.com");
  });

  it("reads scanned cards and ignores other barcodes", () => {
    expect(parseCardScan("9a108fb6")).toEqual({ kind: "member", member: "9A108FB6" });
    expect(parseCardScan(" https://hub.attiregeeks.com/loyalty/scanner/c/9a108fb6-0921-4ce7-9f33-bdbbc6dd0b4e ")).toEqual({
      kind: "customer",
      id: "9a108fb6-0921-4ce7-9f33-bdbbc6dd0b4e",
    });
    expect(parseCardScan("https://x.test/c/9A108FB6-0921-4CE7-9F33-BDBBC6DD0B4E?t=abc")?.kind).toBe("customer");
    expect(parseCardScan("012345678905")).toBeNull(); // UPC
    expect(parseCardScan("https://example.com/menu")).toBeNull();
  });

  it("compares auth codes", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
  });
});

describe("clover points", () => {
  beforeAll(() => {
    process.env.CLOVER_APP_ID = "TESTAPP";
    process.env.CLOVER_APP_SECRET = "test-secret";
  });

  it("seals tokens so they can't be read from the database", async () => {
    const s = await sealToken("tok_123");
    expect(s).not.toContain("tok_123");
    expect(await openToken(s)).toBe("tok_123");
  });

  const setup = async () => {
    const r = await createBusiness({
      businessName: "Clover Cafe",
      locationName: "Main",
      ownerName: "Cy",
      email: `clover-${randomUUID()}@test.dev`,
      password: "password123",
    });
    const conn = { orgId: r.org.id, locationId: r.loc.id, merchantId: `M${randomUUID().slice(0, 8)}` };
    return conn;
  };
  const customerByPhone = async (orgId: string, phone: string) =>
    (await db.select().from(schema.customers).where(eq(schema.customers.orgId, orgId))).find((c) => c.phone === phone)!;

  it("awards once, handles refunds, and waits for a customer", async () => {
    const conn = await setup();
    const contact = { name: "Ana Lee", phone: "(604) 555-0101", email: null };

    // Paid but no customer yet: nothing.
    let r = await applyCloverOrder({ conn, cloverOrderId: "O1", earnableCents: 2000, contact: null });
    expect(r.points).toBe(0);

    // Staff attach the customer: 2000 cents * 10 pts/$ = 200.
    r = await applyCloverOrder({ conn, cloverOrderId: "O1", earnableCents: 2000, contact });
    expect(r.points).toBe(200);
    // Same webhook again: no change.
    r = await applyCloverOrder({ conn, cloverOrderId: "O1", earnableCents: 2000, contact });
    expect(r.points).toBe(0);

    let c = await customerByPhone(conn.orgId, "+16045550101");
    expect(c.pointsBalance).toBe(200);
    expect(c.visitCount).toBe(1);
    expect(c.totalSpentCents).toBe(2000);

    // Half refunded on Clover.
    r = await applyCloverOrder({ conn, cloverOrderId: "O1", earnableCents: 1000, contact });
    expect(r.points).toBe(-100);
    c = await customerByPhone(conn.orgId, "+16045550101");
    expect(c.pointsBalance).toBe(100);
    expect(c.totalSpentCents).toBe(1000);

    const orders = await db.select().from(schema.orders).where(eq(schema.orders.customerId, c.id));
    expect(orders).toHaveLength(1);
    expect(orders[0].notes).toBe("Clover POS");
    expect(orders[0].pointsEarned).toBe(100);
  });

  it("moves points when the customer on the order changes, and never goes below zero", async () => {
    const conn = await setup();
    const email = `b-${randomUUID()}@test.dev`;
    await applyCloverOrder({ conn, cloverOrderId: "O2", earnableCents: 1500, contact: { name: null, phone: "6045550102", email: null } });
    await applyCloverOrder({ conn, cloverOrderId: "O2", earnableCents: 1500, contact: { name: null, phone: null, email } });
    const a = await customerByPhone(conn.orgId, "+16045550102");
    expect(a.pointsBalance).toBe(0);
    const [b] = await db.select().from(schema.customers).where(eq(schema.customers.email, email));
    expect(b.pointsBalance).toBe(150);

    // b spends their points, then the order is fully refunded: balance stays at 0.
    await db.update(schema.customers).set({ pointsBalance: 50 }).where(eq(schema.customers.id, b.id));
    await applyCloverOrder({ conn, cloverOrderId: "O2", earnableCents: 0, contact: { name: null, phone: null, email } });
    const [b2] = await db.select().from(schema.customers).where(eq(schema.customers.id, b.id));
    expect(b2.pointsBalance).toBe(0);
  });

  it("gives the tier bonus", async () => {
    const conn = await setup();
    await db
      .update(schema.organizations)
      .set({ tiers: [{ name: "Gold", minPoints: 0, bonusPct: 50 }] })
      .where(eq(schema.organizations.id, conn.orgId));
    const r = await applyCloverOrder({ conn, cloverOrderId: "O3", earnableCents: 1000, contact: { name: null, phone: "6045550103", email: null } });
    expect(r.points).toBe(150);
  });
});

describe("clover card scans", () => {
  beforeAll(() => {
    process.env.CLOVER_APP_ID = "TESTAPP";
    process.env.CLOVER_APP_SECRET = "test-secret";
    process.env.CLOVER_ENV = "sandbox";
  });
  afterEach(() => vi.unstubAllGlobals());

  it("finds the member, attaches them to the open order and gives the points", async () => {
    const r = await createBusiness({
      businessName: "Scan Cafe",
      locationName: "Main",
      ownerName: "Sy",
      email: `scan-${randomUUID()}@test.dev`,
      password: "password123",
    });
    const merchantId = `M${randomUUID().slice(0, 8).toUpperCase()}`;
    await db.insert(schema.cloverConnections).values({
      orgId: r.org.id,
      locationId: r.loc.id,
      merchantId,
      accessToken: await sealToken("stored-token"),
    });
    const member = await upsertCustomer(db, r.org.id, { name: "Priya Shah", phone: "6045550199" });
    const memberNo = member.id.replace(/-/g, "").slice(0, 8).toUpperCase();

    const calls: { method: string; path: string; body?: unknown; auth: string | null }[] = [];
    let knownInClover = false;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      const u = new URL(url);
      const method = init?.method ?? "GET";
      const auth = new Headers(init?.headers).get("authorization");
      calls.push({ method, path: u.pathname + u.search, body: init?.body ? JSON.parse(String(init.body)) : undefined, auth });
      const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200 });
      const p = u.pathname;
      if (p === `/v3/merchants/${merchantId}`) return auth === "Bearer device-token" ? json({ id: merchantId }) : new Response("no", { status: 401 });
      if (p === `/v3/merchants/${merchantId}/customers` && method === "GET") return json({ elements: knownInClover ? [{ id: "CUST1" }] : [] });
      if (p === `/v3/merchants/${merchantId}/customers` && method === "POST") return json({ id: "CUST1" });
      if (p === `/v3/merchants/${merchantId}/orders/ORDER1` && method === "POST") return json({ id: "ORDER1" });
      if (p === `/v3/merchants/${merchantId}/orders/ORDER1`)
        return json({ payments: { elements: [{ amount: 2000, taxAmount: 0, result: "SUCCESS" }] }, customers: { elements: [{ id: "CUST1" }] } });
      if (p === `/v3/merchants/${merchantId}/customers/CUST1`)
        return json({ firstName: "Priya", lastName: "Shah", phoneNumbers: { elements: [{ phoneNumber: "+16045550199" }] } });
      return new Response("unexpected", { status: 500 });
    });

    // Wrong token: refused.
    await expect(handleCloverScan({ merchantId, token: "nope", code: memberNo, orderId: "ORDER1" })).rejects.toMatchObject({ code: "unauthorized" });
    // A product barcode: quiet.
    await expect(handleCloverScan({ merchantId, token: "device-token", code: "012345678905" })).rejects.toMatchObject({ code: "not_a_card" });

    const res = await handleCloverScan({ merchantId, token: "device-token", code: memberNo, orderId: "ORDER1" });
    expect(res.attached).toBe(true);
    expect(res.customer.name).toBe("Priya Shah");
    expect(res.customer.points).toBe(200); // order already paid: $20 x 10 pts

    // Not in the merchant's Clover customers: we never create one (no customer write
    // permission), and the points still come from the scan.
    expect(calls.some((c) => c.method === "POST" && c.path.endsWith("/customers"))).toBe(false);
    expect(calls.some((c) => c.method === "POST" && c.path.endsWith("/orders/ORDER1"))).toBe(false);

    // Already a Clover customer: shown on the Clover order. Scanning again changes no points.
    knownInClover = true;
    const again = await handleCloverScan({ merchantId, token: "device-token", code: memberNo, orderId: "ORDER1" });
    const attach = calls.find((c) => c.method === "POST" && c.path.endsWith("/orders/ORDER1"))!;
    expect(attach.body).toEqual({ customers: [{ id: "CUST1" }] });
    expect(attach.auth).toBe("Bearer device-token");
    expect(again.customer.points).toBe(200);
  });
});

describe("clover installs by new merchants", () => {
  beforeAll(() => {
    process.env.CLOVER_APP_ID = "TESTAPP";
    process.env.CLOVER_APP_SECRET = "test-secret";
  });

  const grant = (merchantId: string): CloverGrant => ({
    merchantId,
    accessToken: "tok_new",
    accessTokenExpiresAt: null,
    refreshToken: null,
    refreshTokenExpiresAt: null,
    merchant: { name: "Kits Bakery", ownerName: "Kim Lee", email: "kim@example.com", phone: null, city: "Vancouver" },
  });

  it("keeps the approval sealed while they sign up, and rejects tampering", async () => {
    const sealed = await sealPendingGrant(grant("MNEW00001"));
    expect(sealed).not.toContain("tok_new");
    expect(sealed).not.toContain("Kits Bakery");
    const g = await openPendingGrant(sealed);
    expect(g?.merchant.name).toBe("Kits Bakery");
    expect(await openPendingGrant(sealed.slice(0, -4) + "AAAA")).toBeNull();
    expect(await openPendingGrant("")).toBeNull();
  });

  it("links the approval to the new business's location", async () => {
    const r = await createBusiness({
      businessName: "Kits Bakery",
      locationName: "Vancouver",
      ownerName: "Kim Lee",
      email: `kits-${randomUUID()}@test.dev`,
      password: "password123",
    });
    const merchantId = `M${randomUUID().slice(0, 8).toUpperCase()}`;
    const row = await saveCloverConnection({ orgId: r.org.id, locationId: r.loc.id, grant: grant(merchantId) });
    expect(row.merchantName).toBe("Kits Bakery");
    expect(row.locationId).toBe(r.loc.id);
    expect(await openToken(row.accessToken)).toBe("tok_new");

    // Connecting Clover makes the business free, with no trial end.
    const [o] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, r.org.id));
    expect(o.freeViaClover).toBe(true);
    expect(o.plan).toBe("active");
    expect(o.trialEndsAt).toBeNull();
  });

  it("makes a business on a paid plan free when it connects Clover, and keeps it on when Stripe ends the plan", async () => {
    const r = await createBusiness({
      businessName: "Paid Cafe",
      locationName: "Burnaby",
      ownerName: "Pat Doe",
      email: `paid-${randomUUID()}@test.dev`,
      password: "password123",
    });
    const subId = `sub_${randomUUID()}`;
    await db
      .update(schema.organizations)
      .set({ plan: "active", stripeCustomerId: `cus_${randomUUID()}`, stripeSubscriptionId: subId, subscriptionStatus: "active", billingPlan: "growth" })
      .where(eq(schema.organizations.id, r.org.id));
    const merchantId = `M${randomUUID().slice(0, 8).toUpperCase()}`;
    await saveCloverConnection({ orgId: r.org.id, locationId: r.loc.id, grant: grant(merchantId) });

    // Stripe then reports the plan as cancelled: access must stay on.
    await applySubscription({ id: subId, status: "canceled", customer: "cus_x", metadata: { orgId: r.org.id }, items: { data: [] } });
    const [o] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, r.org.id));
    expect(o.freeViaClover).toBe(true);
    expect(o.plan).toBe("active");
    expect(o.trialEndsAt).toBeNull();
    expect(o.subscriptionStatus).toBe("canceled");
  });
});
