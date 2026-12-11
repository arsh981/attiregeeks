import { describe, expect, it } from "vitest";
import { letterSizes, recommendSize } from "@/lib/fit";

const sizes = ["S", "M", "L", "XL", "2XL", "3XL"];

describe("size finder", () => {
  it("orders letter sizes and ignores others", () => {
    expect(letterSizes(["XL", "S", "M"])).toEqual(["S", "M", "XL"]);
    expect(letterSizes(["30g", "50g"])).toBeNull();
  });
  it("gives M for an average man", () => {
    expect(recommendSize({ sex: "male", heightCm: 175, weightKg: 75 }, sizes)).toBe("M");
  });
  it("goes up for heavier or broader bodies", () => {
    expect(recommendSize({ sex: "male", heightCm: 185, weightKg: 95 }, sizes)).toBe("XL");
    expect(recommendSize({ sex: "male", heightCm: 175, weightKg: 75, chest: 1, stomach: 1 }, sizes)).toBe("L");
  });
  it("clamps to what the product has", () => {
    expect(recommendSize({ sex: "female", heightCm: 150, weightKg: 42 }, sizes)).toBe("S");
    expect(recommendSize({ sex: "male", heightCm: 200, weightKg: 160 }, sizes)).toBe("3XL");
  });
});
