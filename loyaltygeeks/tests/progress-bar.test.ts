import { describe, expect, it } from "vitest";
import { leavesPage } from "@/components/progress-bar";

const at = (u: string) => new URL(u, "https://hub.test/loyalty/dashboard/customers?q=a");

describe("progress bar", () => {
  it("shows only for links that load another page of the site", () => {
    const here = at("");
    expect(leavesPage(at("/loyalty/dashboard/orders"), here)).toBe(true);
    expect(leavesPage(at("?q=b"), here)).toBe(true);
    expect(leavesPage(at("?q=a#top"), here)).toBe(false);
    expect(leavesPage(at("https://google.com/"), here)).toBe(false);
    expect(leavesPage(at("tel:+15550100"), here)).toBe(false);
  });
});
