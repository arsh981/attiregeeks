import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import type Stripe from "stripe";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { createBusiness } from "@/server/onboarding";
import { orgHasAccess, setTrialEnd } from "@/server/platform";
import { applySubscription, handleBillingEvent, type SubscriptionLike } from "@/server/billing";
import { formatPlanPrice, isPlanId, planFromLookupKey, planLookupKey, statusGivesAccess } from "@/lib/plans";

const newOrg = async () => {
  const r = await createBusiness({
    businessName: "Billing Cafe",
    locationName: "Main",
    ownerName: "Bo",
    email: `billing-${randomUUID()}@test.dev`,
    password: "password123",
  });
  return r.org.id as string;
};

const sub = (orgId: string, status: string, plan = "growth"): SubscriptionLike => ({
  id: `sub_${randomUUID()}`,
  status,
  customer: `cus_${randomUUID()}`,
  metadata: { app: "loyaltygeeks", orgId, plan },
  items: { data: [{ current_period_end: 1_900_000_000, price: { lookup_key: `lg_${plan}_monthly_cad` } }] },
});

const getOrg = async (id: string) => (await db.select().from(schema.organizations).where(eq(schema.organizations.id, id)))[0];

describe("plan billing", () => {
  it("turns access on when a subscription is active and off when it's cancelled", async () => {
    const orgId = await newOrg();
    await setTrialEnd(orgId, 0);
    expect(await orgHasAccess(orgId)).toBe(false);

    const s = sub(orgId, "active");
    await applySubscription(s);
    let o = await getOrg(orgId);
    expect(o.plan).toBe("active");
    expect(o.billingPlan).toBe("growth");
    expect(o.stripeSubscriptionId).toBe(s.id);
    expect(o.currentPeriodEnd?.getTime()).toBe(1_900_000_000_000);
    expect(await orgHasAccess(orgId)).toBe(true);

    await applySubscription({ ...s, status: "past_due" });
    expect(await orgHasAccess(orgId)).toBe(true);

    await applySubscription({ ...s, status: "canceled" });
    o = await getOrg(orgId);
    expect(o.plan).toBe("trial");
    expect(o.subscriptionStatus).toBe("canceled");
    expect(await orgHasAccess(orgId)).toBe(false);
  });

  it("finds the business by Stripe customer when metadata has no org", async () => {
    const orgId = await newOrg();
    const s = sub(orgId, "active", "pro");
    await applySubscription(s);
    await applySubscription({ ...s, status: "unpaid", metadata: {} });
    expect((await getOrg(orgId)).subscriptionStatus).toBe("unpaid");
    expect((await getOrg(orgId)).billingPlan).toBe("pro");
  });

  it("ignores subscriptions that aren't LoyaltyGeeks (e.g. SignageGeeks on the same Stripe account)", async () => {
    const orgId = await newOrg();
    const s = { ...sub(orgId, "active"), metadata: { orgId } };
    await handleBillingEvent({ type: "customer.subscription.updated", data: { object: s } } as unknown as Stripe.Event);
    expect((await getOrg(orgId)).stripeSubscriptionId).toBeNull();
  });

  it("knows its plans", () => {
    expect(isPlanId("starter")).toBe(true);
    expect(isPlanId("enterprise")).toBe(false);
    expect(statusGivesAccess("trialing")).toBe(true);
    expect(statusGivesAccess("incomplete")).toBe(false);
    expect(formatPlanPrice(19900)).toBe("$199 CAD");
  });

  it("uses separate Stripe prices for CAD and still reads the older USD keys", () => {
    expect(planLookupKey("starter")).toBe("lg_starter_monthly_cad");
    expect(planFromLookupKey("lg_starter_monthly_cad")).toBe("starter");
    expect(planFromLookupKey("lg_pro_monthly")).toBe("pro");
    expect(planFromLookupKey("other_pro_monthly")).toBeNull();
    expect(planFromLookupKey(null)).toBeNull();
  });
});
