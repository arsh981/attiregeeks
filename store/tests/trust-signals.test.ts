import { describe, expect, it } from "vitest";
import { addBusinessDays, deliveryEstimate } from "@/lib/delivery";
import { measuringTips, onlySizes, splitSizeGuide } from "@/lib/size-guide";

const iso = (d: Date) => d.toISOString().slice(0, 10);

describe("delivery estimate", () => {
  it("counts business days, skipping weekends and fixed holidays", () => {
    expect(iso(addBusinessDays("2026-12-24", 1))).toBe("2026-12-28"); // over Christmas, Boxing Day and Sunday
    expect(iso(addBusinessDays("2026-12-31", 1))).toBe("2027-01-04");
    expect(iso(addBusinessDays("2026-06-05", 7))).toBe("2026-06-16");
  });

  it("uses the shopper's country, or Canada when it isn't known", () => {
    const now = new Date("2026-06-02T03:00:00Z"); // still Monday June 1 in Vancouver
    expect(deliveryEstimate("CA", now)).toEqual({ code: "CA", place: "Canada", from: "Jun 10", to: "Jun 22" });
    expect(deliveryEstimate("DE", now)).toEqual({ code: "DE", place: "Germany", from: "Jun 17", to: "Jul 6" });
    expect(deliveryEstimate("us", now).place).toBe("the United States");
    for (const unknown of [null, "XX", "T1"]) expect(deliveryEstimate(unknown, now).code).toBe("CA");
  });
});

const table = (unit: string, head: string[], rows: string[][]) =>
  `<div class="table-responsive dynamic" data-unit-system="x">\n<table cellpadding="5">\n<tbody>\n${[["\u00a0", ...head.map((h) => `<strong>${h} (${unit})</strong>`)], ...rows].map((r) => `<tr>\n${r.map((c) => `<td>${c}</td>`).join("\n")}\n</tr>`).join("\n")}\n</tbody>\n</table>\n</div>`;

describe("size guide", () => {
  const html = `<p>Soft.</p>\n<p>• Cotton<br>• Pre-shrunk<br><br></p>\n<p><strong class="size-guide-title">Size guide</strong></p>\n${table("inches", ["LENGTH", "CHEST"], [["<strong>S</strong>", "28.0", "34-37"], ["<strong>2XL</strong>", "26 ¾", "27 ⅝-37 ¾"]])}\n${table("cm", ["LENGTH", "CHEST"], [["S", "71.1", "86.4-94"]])}`;

  it("moves Printful's tables out of the description", () => {
    const { html: rest, guide } = splitSizeGuide(html);
    expect(rest).toBe("<p>Soft.</p>\n<p>• Cotton<br>• Pre-shrunk</p>");
    expect(guide).toEqual({
      inches: { columns: ["Length", "Chest"], rows: [{ size: "S", values: ["28", "34–37"] }, { size: "2XL", values: ["26 ¾", "27 ⅝–37 ¾"] }] },
      cm: { columns: ["Length", "Chest"], rows: [{ size: "S", values: ["71.1", "86.4–94"] }] },
    });
    expect(measuringTips(guide!).map(([n]) => n)).toEqual(["Length", "Chest"]);
  });

  it("copes with a heading in the last paragraph, tables without a wrapper, and no table at all", () => {
    const bare = `<p>• Lined hood<br><br><strong>Size guide</strong></p>${table("inches", ["WIDTH"], [["S", "20"]]).replace(/<\/?div[^>]*>/g, "")}`;
    expect(splitSizeGuide(bare).html).toBe("<p>• Lined hood</p>");
    const other = "<p>Care</p><table><tr><td>Wash</td><td>Cold</td></tr></table>";
    expect(splitSizeGuide(other)).toEqual({ html: other, guide: null });
  });

  it("names the polo's lettered columns and shows only the sizes on sale", () => {
    const { guide } = splitSizeGuide(table("inches", ["A", "B", "C"], [["S", "29", "40 ½", "20"], ["XXL", "33", "54", "22 ½"], ["5XL", "34 ½", "63", "24"]]));
    expect(guide!.inches!.columns).toEqual(["Length", "Chest (all around)", "Sleeve from center back"]);
    expect(onlySizes(guide!.inches!, ["S", "2XL"]).rows.map((r) => r.size)).toEqual(["S", "XXL"]);
    expect(onlySizes(guide!.inches!, ["One size"]).rows).toHaveLength(3);
  });
});
