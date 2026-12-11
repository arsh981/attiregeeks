import { describe, expect, it } from "vitest";
import { brandForHost, brandsShownOn } from "@/lib/brand";

describe("brand by host", () => {
  it("maps wellness subdomains to WellnessGeeks and everything else to AttireGeeks", () => {
    expect(brandForHost("wellness.attiregeeks.com", "")).toBe("wellness");
    expect(brandForHost("wellness.localhost:3000", "")).toBe("wellness");
    expect(brandForHost("attiregeeks.com", "")).toBe("attire");
    expect(brandForHost("www.attiregeeks.com", "")).toBe("attire");
    expect(brandForHost(null, "")).toBe("attire");
    expect(brandForHost("preview.example.dev", "preview.example.dev")).toBe("wellness");
  });

  it("keeps shilajit on the main store until the wellness site is live", () => {
    expect(brandsShownOn("attire", false)).toEqual(["attire", "wellness"]);
    expect(brandsShownOn("attire", true)).toEqual(["attire"]);
    expect(brandsShownOn("wellness", false)).toEqual(["wellness"]);
  });
});
