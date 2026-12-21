import { describe, expect, it } from "vitest";
import { cleanRewardLevels, cleanTiers, moneyOffLabel, nextRewardText, rewardOptions, currencySymbol, formatMoney, isCurrency, normalizePhone, tierFor, withTierBonus, pointsForSpend, pointsToNextReward, priceOrder, renderTemplate, rewardsAvailable, slugify } from "@/lib/loyalty";
import { customerIdFromQr } from "@/lib/scan";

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

describe("VIP tiers", () => {
  const tiers = [
    { name: "Gold", minPoints: 5000, bonusPct: 25 },
    { name: "Silver", minPoints: 1000, bonusPct: 10 },
    { name: " ", minPoints: 1, bonusPct: 5 },
  ];
  it("finds the current and next tier from lifetime points", () => {
    expect(tierFor(0, tiers)).toEqual({ tier: null, next: tiers[1], toNext: 1000 });
    expect(tierFor(1200, tiers).tier?.name).toBe("Silver");
    expect(tierFor(1200, tiers).toNext).toBe(3800);
    expect(tierFor(9000, tiers)).toMatchObject({ tier: { name: "Gold" }, next: null, toNext: 0 });
    expect(tierFor(500, [])).toEqual({ tier: null, next: null, toNext: 0 });
  });
  it("drops blank tiers and sorts them", () => {
    expect(cleanTiers(tiers).map((t) => t.name)).toEqual(["Silver", "Gold"]);
  });
  it("adds the tier bonus to earned points", () => {
    expect(withTierBonus(100, { name: "Gold", minPoints: 0, bonusPct: 25 })).toBe(125);
    expect(withTierBonus(99, { name: "Silver", minPoints: 0, bonusPct: 10 })).toBe(108);
    expect(withTierBonus(100, null)).toBe(100);
    expect(withTierBonus(-50, { name: "Gold", minPoints: 0, bonusPct: 25 })).toBe(-50);
  });
});

describe("card QR codes", () => {
  const id = "0f8fad5b-d9cb-469f-a165-70867728950e";
  it("reads the customer from new and old card links", () => {
    expect(customerIdFromQr(`https://hub.attiregeeks.com/loyalty/scanner/c/${id}`)).toBe(id);
    expect(customerIdFromQr(`https://hub.attiregeeks.com/loyalty/dashboard/customers/${id.toUpperCase()}`)).toBe(id);
    expect(customerIdFromQr(`https://x.test/c/${id}?t=abc`)).toBe(id);
    expect(customerIdFromQr("https://example.com/menu")).toBeNull();
  });
});

describe("currency", () => {
  it("formats rupees with the Indian grouping", () => {
    expect(formatMoney(12345678, "inr")).toBe("₹1,23,456.78");
    expect(formatMoney(50000, "INR")).toBe("₹500.00");
    expect(currencySymbol("inr")).toBe("₹");
  });
  it("keeps dollars as before and falls back to USD for unknown codes", () => {
    expect(formatMoney(123456)).toBe("$1,234.56");
    expect(formatMoney(500, "usd")).toBe("$5.00");
    expect(formatMoney(500, "xyz")).toBe("$5.00");
    expect(isCurrency("inr")).toBe(true);
    expect(isCurrency("eur")).toBe(false);
  });
});

describe("reward levels", () => {
  const org = { rewardThreshold: 10000, rewardValueCents: 500, currency: "usd" };
  const options = rewardOptions(org, [
    { id: "c", name: "$15 off", pointsCost: 30000, valueCents: 1500 },
    { id: "b", name: "$10 off", pointsCost: 20000, valueCents: 1000 },
  ]);

  it("shows the best reward ready, or how far the first one is", () => {
    expect(nextRewardText(2500, options)).toBe("7,500 pts to $5 off");
    expect(nextRewardText(10000, options)).toBe("$5 off ready!");
    expect(nextRewardText(29999, options)).toBe("$10 off ready!");
    expect(nextRewardText(90000, options)).toBe("$15 off ready!");
    expect(moneyOffLabel(750, "usd")).toBe("$7.50 off");
  });

  it("checks the levels an owner types in", () => {
    const blank = { points: null, valueCents: null };
    expect(cleanRewardLevels([{ points: 20000, valueCents: 1000 }, blank, { points: 10000, valueCents: 500 }])).toEqual([
      { points: 10000, valueCents: 500 },
      { points: 20000, valueCents: 1000 },
    ]);
    expect(() => cleanRewardLevels([blank])).toThrow(/at least one/);
    expect(() => cleanRewardLevels([{ points: 10000, valueCents: null }])).toThrow(/above 0/);
    expect(() => cleanRewardLevels([{ points: NaN, valueCents: 500 }])).toThrow(/above 0/);
    expect(() => cleanRewardLevels([{ points: 1, valueCents: 500 }, { points: 1, valueCents: 600 }])).toThrow(/different number/);
    expect(() => cleanRewardLevels([{ points: 1, valueCents: 500 }, { points: 2, valueCents: 400 }])).toThrow(/more money off/);
  });
});
