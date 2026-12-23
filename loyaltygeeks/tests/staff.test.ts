import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { upsertCustomer } from "@/server/customers";
import { reviewShare } from "@/server/reviews";
import { normalizeReviewUrl } from "@/lib/review-link";
import { setTransportForTests, unsubscribeCustomer } from "@/server/messaging";
import {
  activityByLocation,
  activityByStaff,
  activityTotals,
  addStoreCredit,
  getReceipt,
  isDuplicate,
  listActivity,
  parseReceipt,
  reviewAskStatus,
  reviewByLink,
  staffReviewLink,
  sellGiftCard,
  spendGiftCard,
  spendStoreCredit,
  staffPurchase,
  staffRedeem,
  staffReviewRequest,
  staffVisit,
  type Actor,
} from "@/server/staff";
import { customerIdFromQr, giftCodeFromQr, normalizeGiftCode, scanPath, scanTarget } from "@/lib/scan";

let org: typeof schema.organizations.$inferSelect;
let loc: typeof schema.locations.$inferSelect;
let loc2: typeof schema.locations.$inferSelect;
let user: typeof schema.users.$inferSelect;
let actor: Actor;
const sent: string[] = [];
const PHOTO = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQ==";

beforeEach(async () => {
  sent.length = 0;
  setTransportForTests({
    email: async (m) => (sent.push(m.text), { ok: true, providerId: "re_1" }),
    sms: async (m) => (sent.push(m.body), { ok: true, providerId: "SM1" }),
  });
  [org] = await db.insert(schema.organizations).values({ name: "Scan Cafe", slug: `s-${randomUUID()}` }).returning();
  [loc] = await db.insert(schema.locations).values({ orgId: org.id, name: "Main", slug: "main" }).returning();
  [loc2] = await db.insert(schema.locations).values({ orgId: org.id, name: "Kits", slug: "kits" }).returning();
  [user] = await db.insert(schema.users).values({ email: `${randomUUID()}@x.test`, name: "Sam", passwordHash: "x" }).returning();
  actor = { orgId: org.id, userId: user.id, locationId: loc.id };
});
afterEach(() => setTransportForTests(null));

const cust = async (id: string) => (await db.select().from(schema.customers).where(eq(schema.customers.id, id)))[0]!;

describe("QR codes", () => {
  it("reads customer cards and gift cards", () => {
    const id = randomUUID();
    expect(customerIdFromQr(`https://x/loyalty/scanner/c/${id}`)).toBe(id);
    expect(giftCodeFromQr("https://hub.attiregeeks.com/loyalty/g/ABCD-EFGH-JKMN")).toBe("ABCD-EFGH-JKMN");
    expect(scanTarget("https://x/g/abcdefghjkmn?x=1")).toEqual({ kind: "gift", code: "ABCD-EFGH-JKMN" });
    expect(scanTarget("hello")).toBeNull();
    // Barcode cards carry only the member number.
    expect(scanTarget("1a2b3c4d")).toEqual({ kind: "member", code: "1A2B3C4D" });
    expect(scanPath({ kind: "member", code: "1A2B3C4D" })).toBe("/scanner/m/1A2B3C4D");
    expect(normalizeGiftCode("abcd efgh jkm")).toBeNull();
  });
});

describe("purchases and visits", () => {
  it("adds purchase points, stores the receipt photo and logs who did it", async () => {
    const c = await upsertCustomer(db, org.id, { phone: "6045550111", name: "Ann" });
    const r = await staffPurchase(actor, { customerId: c.id, amountCents: 1250, receipt: PHOTO });
    expect(r).toEqual({ points: 125, amountCents: 1250 });
    expect((await cust(c.id)).pointsBalance).toBe(125);
    const [a] = await listActivity({ orgId: org.id });
    expect(a).toMatchObject({ action: "purchase", points: 125, amountCents: 1250, hasReceipt: true, staffName: "Sam", locationName: "Main" });
    expect((await getReceipt(org.id, a.id))?.mime).toBe("image/jpeg");
    expect(await getReceipt(randomUUID(), a.id)).toBeNull();
  });

  it("requires a receipt photo when the business turns that on", async () => {
    await db.update(schema.organizations).set({ requireReceiptPhoto: true }).where(eq(schema.organizations.id, org.id));
    const c = await upsertCustomer(db, org.id, { phone: "6045550112" });
    await expect(staffPurchase(actor, { customerId: c.id, amountCents: 500 })).rejects.toThrow(/receipt/);
    expect(() => parseReceipt("data:text/html;base64,AAAA")).toThrow();
  });

  it("rejects silly amounts", async () => {
    const c = await upsertCustomer(db, org.id, { phone: "6045550113" });
    await expect(staffPurchase(actor, { customerId: c.id, amountCents: 900000 })).rejects.toThrow(/too high/);
    await expect(staffPurchase(actor, { customerId: c.id, amountCents: 0 })).rejects.toThrow(/Enter/);
  });

  it("checks in a visit once per cooldown window", async () => {
    const c = await upsertCustomer(db, org.id, { phone: "6045550114" });
    expect(await staffVisit(actor, { customerId: c.id })).toEqual({ points: 50 });
    await expect(staffVisit(actor, { customerId: c.id })).rejects.toThrow(/Already checked in/);
    const after = await cust(c.id);
    expect(after.pointsBalance).toBe(50);
    expect(after.visitCount).toBe(1);
    await db.update(schema.organizations).set({ visitPoints: 0 }).where(eq(schema.organizations.id, org.id));
    await expect(staffVisit(actor, { customerId: c.id })).rejects.toThrow(/turned off/);
  });

  it("counts an offline scan once even if it syncs twice", async () => {
    const c = await upsertCustomer(db, org.id, { phone: "6045550115" });
    const ref = randomUUID();
    const at = new Date(Date.now() - 3600_000).toISOString();
    const first = await staffPurchase(actor, { customerId: c.id, amountCents: 1000, clientRef: ref, offline: true, at });
    const second = await staffPurchase(actor, { customerId: c.id, amountCents: 1000, clientRef: ref, offline: true, at });
    expect(isDuplicate(first)).toBe(false);
    expect(isDuplicate(second)).toBe(true);
    expect((await cust(c.id)).pointsBalance).toBe(100);
    const [a] = await listActivity({ orgId: org.id });
    expect(a.offline).toBe(true);
    expect(Math.abs(a.createdAt.getTime() - new Date(at).getTime())).toBeLessThan(1000);
  });

  it("redeems and logs negative points", async () => {
    const c = await upsertCustomer(db, org.id, { phone: "6045550116" });
    await staffPurchase(actor, { customerId: c.id, amountCents: 15000 });
    await staffRedeem(actor, { customerId: c.id });
    expect((await cust(c.id)).pointsBalance).toBe(500);
    const t = await activityTotals({ orgId: org.id });
    expect(t).toMatchObject({ actions: 2, pointsGiven: 1500, pointsRedeemed: 1000, salesCents: 15000, purchases: 1, redeems: 1 });
  });
});

describe("gift cards and store credit", () => {
  it("sells a gift card and spends it down without going negative", async () => {
    const card = await sellGiftCard(actor, { amountCents: 2500 });
    expect(card.code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    const after = await spendGiftCard(actor, { code: card.code.toLowerCase().replace(/-/g, " "), amountCents: 1000 });
    expect(after.balanceCents).toBe(1500);
    await expect(spendGiftCard(actor, { code: card.code, amountCents: 2000 })).rejects.toThrow(/Only \$15.00 left/);
    await expect(spendGiftCard({ ...actor, orgId: randomUUID() }, { code: card.code, amountCents: 1 })).rejects.toThrow(/No gift card/);
    const t = await activityTotals({ orgId: org.id });
    expect(t).toMatchObject({ giftSoldCents: 2500, giftSpentCents: 1000 });
  });

  it("adds and spends store credit", async () => {
    const c = await upsertCustomer(db, org.id, { phone: "6045550117" });
    expect(await addStoreCredit(actor, { customerId: c.id, amountCents: 800, note: "Cold latte" })).toBe(800);
    expect(await spendStoreCredit(actor, { customerId: c.id, amountCents: 300 })).toBe(500);
    await expect(spendStoreCredit(actor, { customerId: c.id, amountCents: 600 })).rejects.toThrow(/Only \$5.00/);
  });
});

describe("review requests", () => {
  it("texts a review link once per 30 days and logs it", async () => {
    const c = await upsertCustomer(db, org.id, { phone: "6045550118", name: "Bo Lee" });
    expect(await reviewAskStatus(org.id, c.id)).toEqual({ ok: true, channel: "text" });
    expect(await staffReviewRequest(actor, { customerId: c.id })).toBe("text");
    expect(sent[0]).toMatch(/Hi Bo, thanks for visiting Scan Cafe!.*\/r\//);
    expect((await reviewAskStatus(org.id, c.id)).ok).toBe(false);
    await expect(staffReviewRequest(actor, { customerId: c.id })).rejects.toThrow(/asked today/);
    expect((await activityTotals({ orgId: org.id })).reviewAsks).toBe(1);
  });

  it("gives staff a link to show when texting isn't set up", async () => {
    setTransportForTests({});
    const c = await upsertCustomer(db, org.id, { phone: "6045550128", name: "Bo Lee" });
    expect(reviewByLink(c)).toBe(true);
    const token = await staffReviewLink(actor, { customerId: c.id });
    expect(await staffReviewLink(actor, { customerId: c.id })).toBe(token);
    expect((await activityTotals({ orgId: org.id })).reviewAsks).toBe(1);
    const share = await reviewShare(org.id, c.id, token);
    expect(share?.url).toMatch(new RegExp(`/r/${token}$`));
    expect(share?.message).toContain(share!.url);
    expect(share?.phone).toBe(c.phone);
    // Not for another business or customer, and gone once answered.
    expect(await reviewShare(randomUUID(), c.id, token)).toBeNull();
    expect(await reviewShare(org.id, randomUUID(), token)).toBeNull();
    await unsubscribeCustomer(c.id);
    expect((await reviewShare(org.id, c.id, token))?.phone).toBeNull();
    await db.update(schema.reviewRequests).set({ respondedAt: new Date() }).where(eq(schema.reviewRequests.token, token));
    expect(await reviewShare(org.id, c.id, token)).toBeNull();
  });

  it("fixes Google links pasted without https and refuses non-links", () => {
    expect(normalizeReviewUrl(" g.page/r/abc/review ")).toBe("https://g.page/r/abc/review");
    expect(normalizeReviewUrl("https://search.google.com/local/writereview?placeid=X")).toBe("https://search.google.com/local/writereview?placeid=X");
    for (const bad of ["", "my cafe", "cafe", "javascript:alert(1)"]) expect(normalizeReviewUrl(bad)).toBeNull();
  });
});

describe("reports", () => {
  it("splits activity by team member and location", async () => {
    const c = await upsertCustomer(db, org.id, { phone: "6045550119" });
    await staffPurchase(actor, { customerId: c.id, amountCents: 1000 });
    await staffPurchase({ ...actor, locationId: loc2.id }, { customerId: c.id, amountCents: 2000 });
    await staffPurchase({ ...actor, locationId: loc2.id, userId: null }, { customerId: c.id, amountCents: 3000 });
    const byLoc = await activityByLocation({ orgId: org.id });
    expect(byLoc.find((r) => r.name === "Kits")?.salesCents).toBe(5000);
    const byStaff = await activityByStaff({ orgId: org.id });
    expect(byStaff.find((r) => r.name === "Sam")?.purchases).toBe(2);
    expect((await listActivity({ orgId: org.id, locationId: loc.id })).length).toBe(1);
    expect((await listActivity({ orgId: org.id, days: 1, actions: ["visit"] })).length).toBe(0);
    // Old rows drop out of a "today" filter.
    await db.update(schema.staffActions).set({ createdAt: sql`now() - interval '3 days'` }).where(eq(schema.staffActions.orgId, org.id));
    expect((await activityTotals({ orgId: org.id, days: 1 })).actions).toBe(0);
  });
});
