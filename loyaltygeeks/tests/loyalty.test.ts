import { describe, expect, it } from "vitest";
import { normalizePhone, pointsForSpend, pointsToNextReward, priceOrder, renderTemplate, rewardsAvailable, slugify } from "@/lib/loyalty";

const rules = { pointsPerDollar: 10, rewardThreshold: 1000, rewardValueCents: 1000, taxRateBps: 500 };

describe("loyalty math", () => {
  it("earns whole points per dollar", () => {
    expect(pointsForSpend(1299, 10)).toBe(129);
    expect(pointsForSpend(0, 10)).toBe(0);
    expect(pointsForSpend(-50, 10)).toBe(0);
  });

  it("counts rewards and points to next", () => {
    expect(rewardsAvailable(2500, 1000)).toBe(2);
    expect(pointsToNextReward(2500, 1000)).toBe(500);
    expect(pointsToNextReward(0, 1000)).toBe(1000);
  });

  it("prices an order with tax and earns on pre-tax spend", () => {
    const t = priceOrder([{ unitPriceCents: 525, quantity: 2 }, { unitPriceCents: 895, quantity: 1 }], rules);
    expect(t.subtotalCents).toBe(1945);
    expect(t.taxCents).toBe(97);
    expect(t.totalCents).toBe(2042);
    expect(t.pointsEarned).toBe(194);
    expect(t.pointsRedeemed).toBe(0);
  });

  it("applies a reward only when the balance covers it", () => {
    const lines = [{ unitPriceCents: 1500, quantity: 1 }];
    expect(priceOrder(lines, rules, { redeemReward: true, pointsBalance: 999 }).discountCents).toBe(0);
    const t = priceOrder(lines, rules, { redeemReward: true, pointsBalance: 1000 });
    expect(t.discountCents).toBe(1000);
    expect(t.pointsRedeemed).toBe(1000);
    expect(t.pointsEarned).toBe(50); // earns on the $5 actually paid
  });

  it("caps the reward at the subtotal", () => {
    const t = priceOrder([{ unitPriceCents: 400, quantity: 1 }], rules, { redeemReward: true, pointsBalance: 5000 });
    expect(t.discountCents).toBe(400);
    expect(t.totalCents).toBe(0);
  });

  it("rejects bad quantities", () => {
    expect(() => priceOrder([{ unitPriceCents: 100, quantity: 0 }], rules)).toThrow();
    expect(() => priceOrder([{ unitPriceCents: 100, quantity: 1.5 }], rules)).toThrow();
  });
});

describe("helpers", () => {
  it("normalizes phone numbers", () => {
    expect(normalizePhone("(604) 555-0101")).toBe("+16045550101");
    expect(normalizePhone("1-604-555-0101")).toBe("+16045550101");
    expect(normalizePhone("+44 20 7946 0958")).toBe("+442079460958");
    expect(normalizePhone("")).toBeNull();
  });
  it("slugifies", () => {
    expect(slugify("Sunny Side Café!")).toBe("sunny-side-caf");
    expect(slugify("***")).toBe("store");
  });
  it("renders templates and keeps unknown placeholders", () => {
    expect(renderTemplate("Hi {name}, {points} pts {x}", { name: "Pri", points: 200 })).toBe("Hi Pri, 200 pts {x}");
  });
});
