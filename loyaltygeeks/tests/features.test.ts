import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { combinedBonusPct, FEATURE_DEFAULTS, FEATURE_KEYS, isBirthday, localDate, parseCoordinates, pointsMultiplier, weekStreak, type FeatureKey } from "@/lib/features";
import { upsertCustomer } from "@/server/customers";
import { applyCloverOrder } from "@/server/clover";
import { recordReferral, findReferrer } from "@/server/extras";
import { challengeProgress, getCardExtras, getFeatures, saveFeatureConfig, setFeatureEnabled, stampCard } from "@/server/features";
import { setTransportForTests } from "@/server/messaging";
import { templateOfferIdeas } from "@/server/ai";
import { createOffer, endOffer, listOffers, offerStats, sendPending } from "@/server/offers";
import { placeOrder, recordInStoreSale, setOrderStatus } from "@/server/orders";
import { staffPurchase, staffSellVip, staffUseBirthday, staffUseOffer, staffUseStamps, type Actor } from "@/server/staff";
import { applePassJson, getCardData, googleLoyaltyClass, googleLoyaltyObject, memberNumber } from "@/server/wallet";

const NAME = "Features Test Cafe";
let org: typeof schema.organizations.$inferSelect;
let loc: typeof schema.locations.$inferSelect;
let actor: Actor;
let ana: typeof schema.customers.$inferSelect;

beforeEach(async () => {
  setTransportForTests({});
  [org] = await db.insert(schema.organizations).values({ name: NAME, slug: `f-${randomUUID()}`, taxRateBps: 0 }).returning();
  [loc] = await db.insert(schema.locations).values({ orgId: org.id, name: "A", slug: "a" }).returning();
  actor = { orgId: org.id, userId: null, locationId: loc.id };
  ana = await customer("Ana", "6045550001", true);
});
afterAll(async () => {
  setTransportForTests(null);
  await db.delete(schema.organizations).where(eq(schema.organizations.name, NAME));
});

const customer = (name: string, phone: string, optIn = false) => upsertCustomer(db, org.id, { name, phone, marketingOptIn: optIn });
const points = async (id: string) => (await db.select().from(schema.customers).where(eq(schema.customers.id, id)))[0]!.pointsBalance;
const buy = (id: string, amountCents = 1000) => recordInStoreSale({ orgId: org.id, locationId: loc.id, amountCents, customer: { id } });
const on = (k: FeatureKey) => setFeatureEnabled(org.id, k, true);
/** Move everything bought so far (and the challenges and stamp start) back in time. */
const backdate = (days: number) => db.update(schema.orders).set({ createdAt: sql`${schema.orders.createdAt} - make_interval(days => ${days})` }).where(eq(schema.orders.orgId, org.id));

describe("switches", () => {
  it("starts with everything off, and nothing changes for a purchase", async () => {
    const f = await getFeatures(org.id);
    for (const k of FEATURE_KEYS) expect(f[k].enabled).toBe(false);
    expect((await buy(ana.id)).points).toBe(100);
    const x = await getCardExtras(org, ana);
    expect(x).toEqual({ offers: null, stamps: null, vip: null, birthday: null, challenges: [], referral: null, boost: null, nearby: null });
  });

  it("keeps settings when switched off and on", async () => {
    await saveFeatureConfig(org.id, "vip", { ...FEATURE_DEFAULTS.vip, name: "Gold club" });
    expect((await getFeatures(org.id)).vip.enabled).toBe(false);
    await on("vip");
    await setFeatureEnabled(org.id, "vip", false);
    await on("vip");
    expect((await getFeatures(org.id)).vip).toMatchObject({ enabled: true, config: { name: "Gold club" } });
  });
});

describe("double points", () => {
  const cfg = (o = {}) => ({ enabled: true, config: { multiplier: 2, days: [2], startHour: 14, endHour: 17, ...o } });
  it("only counts inside the chosen day and hours, in the business time zone", () => {
    const tz = "America/New_York";
    // 29 Dec 2026 is a Tuesday. 19:00 UTC = 2 pm in New York.
    expect(pointsMultiplier(cfg(), new Date("2026-12-29T19:00:00Z"), tz)).toBe(2);
    expect(pointsMultiplier(cfg(), new Date("2026-12-29T18:59:00Z"), tz)).toBe(1);
    expect(pointsMultiplier(cfg(), new Date("2026-12-29T22:00:00Z"), tz)).toBe(1); // 5 pm
    expect(pointsMultiplier(cfg({ startHour: 0, endHour: 24 }), new Date("2026-12-30T04:59:00Z"), tz)).toBe(2); // 11:59 pm Tuesday
    expect(pointsMultiplier({ ...cfg(), enabled: false }, new Date("2026-12-29T19:00:00Z"), tz)).toBe(1);
  });
  it("adds up with tiers and VIP", () => {
    expect(combinedBonusPct(0, 0, 1)).toBe(0);
    expect(combinedBonusPct(25, 50, 1)).toBe(75);
    expect(combinedBonusPct(25, 0, 2)).toBe(150);
  });
  it("doubles till sales, and an offline scan uses the time it was made", async () => {
    await saveFeatureConfig(org.id, "double_points", { multiplier: 2, days: [0, 1, 2, 3, 4, 5, 6], startHour: 0, endHour: 24 });
    await on("double_points");
    expect((await buy(ana.id)).points).toBe(200);
    // Every day except the one two days ago.
    const old = new Date(Date.now() - 2 * 86400_000);
    const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "America/Vancouver" }).format(old));
    await saveFeatureConfig(org.id, "double_points", { multiplier: 2, days: [0, 1, 2, 3, 4, 5, 6].filter((d) => d !== day), startHour: 0, endHour: 24 });
    expect(await staffPurchase(actor, { customerId: ana.id, amountCents: 1000, clientRef: randomUUID(), offline: true, at: old.toISOString() })).toMatchObject({ points: 100 });
  });
  it("a Clover refund takes back the doubled points", async () => {
    await saveFeatureConfig(org.id, "double_points", { multiplier: 2, days: [0, 1, 2, 3, 4, 5, 6], startHour: 0, endHour: 24 });
    await on("double_points");
    const conn = { orgId: org.id, locationId: loc.id, merchantId: `M${randomUUID()}` };
    const contact = { name: "Ana", phone: "6045550001", email: null };
    await applyCloverOrder({ conn, cloverOrderId: "O1", earnableCents: 1000, contact });
    expect(await points(ana.id)).toBe(200);
    await setFeatureEnabled(org.id, "double_points", false);
    await applyCloverOrder({ conn, cloverOrderId: "O1", earnableCents: 0, contact });
    expect(await points(ana.id)).toBe(0);
  });
});

describe("birthday discount", () => {
  const TZ = "America/Vancouver";
  const bornOn = (birthday: string | null) => db.update(schema.customers).set({ birthday }).where(eq(schema.customers.id, ana.id)).returning().then((r) => r[0]!);
  const born = (monthDay: string) => bornOn(`1992-${monthDay}`);
  const today = () => localDate(new Date(), TZ);

  it("matches the day in the business time zone, and 29 February in other years", () => {
    expect(localDate(new Date("2026-07-26T06:59:00Z"), TZ)).toBe("2026-07-25");
    expect(localDate(new Date("2026-07-26T07:00:00Z"), TZ)).toBe("2026-07-26");
    expect(isBirthday("1990-12-25", "2026-12-25")).toBe(true);
    expect(isBirthday("1990-12-25", "2026-12-26")).toBe(false);
    expect(isBirthday(null, "2026-12-25")).toBe(false);
    expect(isBirthday("2000-02-29", "2027-02-28")).toBe(true);
    expect(isBirthday("2000-02-29", "2028-02-28")).toBe(false);
    expect(isBirthday("2000-02-29", "2028-02-29")).toBe(true);
  });
  it("shows on the day and works once, even when two staff press at the same time", async () => {
    await saveFeatureConfig(org.id, "birthday", { percent: 20 });
    const me = await born(today().slice(5));
    expect((await getCardExtras(org, me)).birthday).toBeNull();
    await expect(staffUseBirthday(actor, { customerId: ana.id })).rejects.toThrow("turned off");
    await on("birthday");
    expect((await getCardExtras(org, me)).birthday).toEqual({ percent: 20, ready: true });
    const both = await Promise.allSettled([staffUseBirthday(actor, { customerId: ana.id }), staffUseBirthday(actor, { customerId: ana.id })]);
    expect(both.filter((r) => r.status === "fulfilled")).toEqual([{ status: "fulfilled", value: 20 }]);
    expect((await getCardExtras(org, me)).birthday).toEqual({ percent: 20, ready: false });
    await expect(staffUseBirthday(actor, { customerId: ana.id })).rejects.toThrow("already used");
  });
  it("comes back next year, and not on other days or for another business", async () => {
    await on("birthday");
    await born("06-15");
    const use = (at: string) => staffUseBirthday(actor, { customerId: ana.id }, new Date(at));
    await expect(use("2026-06-14T19:00:00Z")).rejects.toThrow("isn't this customer's birthday");
    expect(await use("2026-06-15T19:00:00Z")).toBe(10);
    await expect(use("2026-06-15T20:00:00Z")).rejects.toThrow("already used");
    expect(await use("2027-06-15T19:00:00Z")).toBe(10);
    await expect(staffUseBirthday({ ...actor, orgId: randomUUID() }, { customerId: ana.id })).rejects.toThrow();
  });
  it("is on the wallet cards while switched on", async () => {
    const text = async () => JSON.stringify(applePassJson((await getCardData(ana.id))!, { passTypeId: "p", teamId: "t" })) + JSON.stringify(googleLoyaltyObject((await getCardData(ana.id))!, "1"));
    expect(await text()).not.toContain("Birthday treat");
    await on("birthday");
    expect((await text()).match(/10% off on your birthday/g)).toHaveLength(2);
  });
});

describe("refer a friend", () => {
  it("pays both once, after the friend's first purchase", async () => {
    await on("referrals");
    expect(await findReferrer(org.id, memberNumber(ana.id))).toBe(ana.id);
    const ben = await customer("Ben", "6045550002");
    await recordReferral(org.id, ana.id, ben.id);
    expect(await points(ana.id)).toBe(0);
    await buy(ben.id);
    await buy(ben.id);
    expect(await points(ana.id)).toBe(200);
    expect(await points(ben.id)).toBe(400);
  });
  it("ignores links while off, self invites, and small purchases", async () => {
    expect(await findReferrer(org.id, memberNumber(ana.id))).toBeNull();
    await on("referrals");
    await saveFeatureConfig(org.id, "referrals", { ...FEATURE_DEFAULTS.referrals, minSpendCents: 2000 });
    await recordReferral(org.id, ana.id, ana.id);
    await buy(ana.id, 5000);
    expect(await points(ana.id)).toBe(500);
    const ben = await customer("Ben", "6045550002");
    await recordReferral(org.id, ana.id, ben.id);
    await buy(ben.id, 1999);
    expect(await points(ana.id)).toBe(500);
    await buy(ben.id, 2000);
    expect(await points(ana.id)).toBe(700);
  });
  it("stops paying the inviter over the limit, and still pays the friend", async () => {
    await on("referrals");
    await saveFeatureConfig(org.id, "referrals", { ...FEATURE_DEFAULTS.referrals, maxPerMonth: 1 });
    for (const [n, p] of [["Ben", "6045550002"], ["Cy", "6045550003"]] as const) {
      const friend = await customer(n, p);
      await recordReferral(org.id, ana.id, friend.id);
      await buy(friend.id);
      expect(await points(friend.id)).toBe(300);
    }
    expect(await points(ana.id)).toBe(200);
  });
  it("an online order pays out when handed over, and cancelling takes it back", async () => {
    await on("referrals");
    const [latte] = await db.insert(schema.menuItems).values({ orgId: org.id, name: "Latte", priceCents: 1000 }).returning();
    const ben = await customer("Ben", "6045550002");
    await recordReferral(org.id, ana.id, ben.id);
    const o = await placeOrder({ orgId: org.id, locationId: loc.id, channel: "online", items: [{ menuItemId: latte!.id, quantity: 1 }], customer: { phone: "6045550002" } });
    expect(await points(ana.id)).toBe(0);
    await setOrderStatus(org.id, o.id, "completed");
    expect(await points(ana.id)).toBe(200);
    await setOrderStatus(org.id, o.id, "cancelled");
    expect(await points(ana.id)).toBe(0);
    expect(await points(ben.id)).toBe(0);
    await buy(ben.id);
    expect(await points(ana.id)).toBe(200);
  });
});

describe("challenges", () => {
  const add = (kind: "visits" | "spend" | "streak", target: number) =>
    db.insert(schema.challenges).values({ orgId: org.id, name: kind, kind, target, bonusPoints: 50, createdAt: new Date(Date.now() - 90 * 86400_000) });

  it("counts a streak week by week and pays once", async () => {
    await on("challenges");
    await add("streak", 3);
    await buy(ana.id);
    await backdate(7);
    await buy(ana.id);
    await backdate(7);
    // Two weeks running, none yet this week: still alive.
    expect((await challengeProgress(org.id, ana.id))[0]).toMatchObject({ have: 2, done: false });
    await buy(ana.id);
    expect(await points(ana.id)).toBe(350);
    await buy(ana.id);
    expect(await points(ana.id)).toBe(450);
  });
  it("pays a spend goal once a month, and visits count days, not receipts", async () => {
    await on("challenges");
    await add("spend", 3000);
    await add("visits", 2);
    await buy(ana.id, 2000);
    const r = await buy(ana.id, 2000);
    await buy(ana.id, 2000);
    expect(await points(ana.id)).toBe(650);
    const p = await challengeProgress(org.id, ana.id);
    expect(p.map((x) => [x.challenge.kind, x.have, x.done])).toEqual(expect.arrayContaining([["spend", 3000, true], ["visits", 1, false]]));
    await setOrderStatus(org.id, r.order.id, "cancelled");
    expect(await points(ana.id)).toBe(400);
  });
  it("week streak helper", () => {
    expect(weekStreak(["2026-12-21", "2026-12-14", "2026-11-30"], "2026-12-21")).toBe(2);
    expect(weekStreak(["2026-12-14"], "2026-12-21")).toBe(0);
  });
});

describe("stamp card", () => {
  it("fills from purchases after it's turned on, gives the reward once and follows refunds", async () => {
    await buy(ana.id);
    await saveFeatureConfig(org.id, "stamps", { needed: 2, reward: "Free coffee", minSpendCents: 500, startedAt: null });
    await on("stamps");
    const card = async () => stampCard(ana.id, (await getFeatures(org.id)).stamps.config);
    expect((await card()).have).toBe(0);
    await buy(ana.id, 499);
    await buy(ana.id);
    await expect(staffUseStamps(actor, { customerId: ana.id })).rejects.toThrow("Only 1 of 2");
    const last = await buy(ana.id);
    expect(await card()).toMatchObject({ have: 2, ready: 1 });
    await setOrderStatus(org.id, last.order.id, "cancelled");
    expect((await card()).ready).toBe(0);
    await buy(ana.id);
    const both = await Promise.allSettled([staffUseStamps(actor, { customerId: ana.id }), staffUseStamps(actor, { customerId: ana.id })]);
    expect(both.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await card()).have).toBe(0);
  });
});

describe("VIP", () => {
  it("adds points while paid up, and renewing extends it", async () => {
    await expect(staffSellVip(actor, { customerId: ana.id })).rejects.toThrow("turned off");
    await on("vip");
    const a = await staffSellVip(actor, { customerId: ana.id });
    expect((await buy(ana.id)).points).toBe(150);
    const b = await staffSellVip(actor, { customerId: ana.id });
    expect(Math.round((b.expiresAt.getTime() - a.expiresAt.getTime()) / 86400_000)).toBe(30);
    await db.update(schema.vipMembers).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(schema.vipMembers.customerId, ana.id));
    expect((await buy(ana.id)).points).toBe(100);
    const log = await db.select().from(schema.staffActions).where(eq(schema.staffActions.customerId, ana.id));
    expect(log.map((l) => [l.action, l.amountCents])).toEqual([["vip_sell", 999], ["vip_sell", 999]]);
  });
});

describe("offers", () => {
  const offer = { title: "$5 off this week", body: "See you soon", audience: "everyone", days: 7, viaSms: false, viaEmail: false, createdBy: null };

  it("needs to be on, and refuses channels that aren't set up", async () => {
    await expect(createOffer(org.id, offer)).rejects.toThrow("Turn on Offers");
    await on("offers");
    await expect(createOffer(org.id, { ...offer, viaSms: true })).rejects.toThrow("Texting isn't set up");
    await expect(createOffer(org.id, { ...offer, audience: "regulars" })).rejects.toThrow("Nobody");
    await expect(createOffer(org.id, { ...offer, audience: randomUUID() })).rejects.toThrow("Pick who");
    expect(await listOffers(org.id)).toHaveLength(0);
  });

  it("texts only people who agreed, skips unsubscribed, never twice", async () => {
    await on("offers");
    const ben = await customer("Ben", "6045550002");
    const gone = await customer("Gone", "6045550003", true);
    await db.update(schema.customers).set({ unsubscribedAt: new Date() }).where(eq(schema.customers.id, gone.id));
    const texts: { to: string; body: string }[] = [];
    setTransportForTests({ sms: async (m) => (texts.push(m), { ok: true, providerId: "x" }) });
    const { offer: o, people } = await createOffer(org.id, { ...offer, viaSms: true });
    expect(people).toBe(2);
    await Promise.all([sendPending(o.id), sendPending(o.id)]);
    expect(texts.map((t) => t.to)).toEqual(["+16045550001"]);
    expect(texts[0]!.body).toContain("$5 off this week. See you soon");
    expect(texts[0]!.body).toContain("STOP");
    expect((await getCardExtras(org, ben)).offers).toHaveLength(1);
    expect((await getCardExtras(org, gone)).offers).toHaveLength(0);
    expect((await listOffers(org.id))[0]).toMatchObject({ people: 2, used: 0, waiting: 0, live: true });
  });

  it("can be used once, only by people who got it, and not after it ends", async () => {
    await on("offers");
    const { offer: o } = await createOffer(org.id, offer);
    const late = await customer("Late", "6045550009");
    await expect(staffUseOffer(actor, { customerId: late.id, offerId: o.id })).rejects.toThrow();
    const both = await Promise.allSettled([1, 2].map(() => staffUseOffer(actor, { customerId: ana.id, offerId: o.id })));
    expect(both.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await getCardExtras(org, ana)).offers).toHaveLength(0);
    const second = await createOffer(org.id, offer);
    await endOffer(org.id, second.offer.id);
    await expect(staffUseOffer(actor, { customerId: ana.id, offerId: second.offer.id })).rejects.toThrow("ended");
  });

  it("can't be used or ended from another business", async () => {
    await on("offers");
    const { offer: o } = await createOffer(org.id, offer);
    const [other] = await db.insert(schema.organizations).values({ name: NAME, slug: `f-${randomUUID()}` }).returning();
    await setFeatureEnabled(other!.id, "offers", true);
    await expect(endOffer(other!.id, o.id)).rejects.toThrow();
    await expect(staffUseOffer({ ...actor, orgId: other!.id }, { customerId: ana.id, offerId: o.id })).rejects.toThrow();
  });

  it("gives standard ideas without AI, from totals only", async () => {
    await buy(ana.id);
    const s = await offerStats(org);
    expect(s).toMatchObject({ averageSpendCents: 1000, groups: { everyone: 1, new: 1, lapsed: 0 } });
    expect(s.purchasesByDay.reduce((a, b) => a + b)).toBe(1);
    expect(JSON.stringify(s)).not.toMatch(/Ana|604555/);
    expect(templateOfferIdeas(s).map((i) => i.audience)).toEqual(["new", "everyone"]);
  });
});

describe("wallet cards", () => {
  const cfg = { passTypeId: "pass.test", teamId: "TEAM" };
  it("look the same as before while everything is off", async () => {
    const pass = applePassJson((await getCardData(ana.id))!, cfg);
    expect(pass).not.toHaveProperty("locations");
    expect(pass.storeCard).not.toHaveProperty("auxiliaryFields");
    expect(pass.storeCard.backFields.map((f) => f.key)).toEqual(["how", "link"]);
  });
  it("show the offer, stamps and nearby places, and only alert people who agreed", async () => {
    await on("offers");
    await on("stamps");
    await saveFeatureConfig(org.id, "nearby", { message: "Hi", places: { [loc.id]: { lat: 49.28, lng: -123.12 } } });
    await on("nearby");
    await customer("Ben", "6045550002");
    const field = async (id: string) => applePassJson((await getCardData(id))!, cfg).storeCard.backFields.find((f) => f.key === "offer");
    expect(await field(ana.id)).toEqual({ key: "offer", label: "Latest offer", value: "No offers right now" });
    await createOffer(org.id, { title: "$5 off", body: "", audience: "everyone", days: 7, viaSms: false, viaEmail: false, createdBy: null });
    expect(await field(ana.id)).toMatchObject({ changeMessage: "%@", value: expect.stringContaining("$5 off (until ") });
    const data = (await getCardData(ana.id))!;
    const pass = applePassJson(data, cfg);
    expect(pass).toMatchObject({ locations: [{ latitude: 49.28, longitude: -123.12, relevantText: "Hi" }] });
    const keys = [pass.storeCard.headerFields, pass.storeCard.primaryFields, pass.storeCard.secondaryFields, (pass.storeCard as { auxiliaryFields?: { key: string }[] }).auxiliaryFields!, pass.storeCard.backFields].flat().map((f) => f.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(googleLoyaltyClass(data, "1")).toMatchObject({ merchantLocations: [{ latitude: 49.28, longitude: -123.12 }] });
    expect(googleLoyaltyObject(data, "1").textModulesData.map((m) => m.id)).toEqual(expect.arrayContaining(["offer0", "stamps"]));
    const [ben] = await db.select().from(schema.customers).where(sql`${schema.customers.orgId} = ${org.id} and ${schema.customers.name} = 'Ben'`);
    expect(await field(ben!.id)).not.toHaveProperty("changeMessage");
  });
  it("reads coordinates from Google Maps", () => {
    expect(parseCoordinates("49.2827, -123.1207")).toEqual({ lat: 49.2827, lng: -123.1207 });
    expect(parseCoordinates("https://www.google.com/maps/place/X/@49.1,-122.9,17z/data=!3m1!3d49.28!4d-123.12")).toEqual({ lat: 49.28, lng: -123.12 });
    expect(parseCoordinates("https://maps.app.goo.gl/abc")).toBeNull();
    expect(parseCoordinates("95, 10")).toBeNull();
  });
});
