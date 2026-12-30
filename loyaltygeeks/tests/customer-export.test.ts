import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db, schema } from "@/db";
import { canExportCustomers } from "@/lib/auth";
import { customersCsv, exportPhone, type ExportCustomer } from "@/lib/customer-export";
import { guessMapping, parseCsv, planImport } from "@/lib/customer-import";
import { exportCustomers } from "@/server/segments";

const base: ExportCustomer = {
  name: "Zoë Lee",
  phone: "+16045550101",
  email: "zoe@x.co",
  birthday: "1990-03-14",
  pointsBalance: 1250,
  lifetimePoints: 3000,
  visitCount: 4,
  totalSpentCents: 12345,
  creditCents: 500,
  lastVisitAt: new Date("2026-12-23T03:00:00Z"),
  marketingOptIn: true,
  unsubscribedAt: null,
  tags: ["vip", "local"],
  homeStore: "Main St",
  createdAt: new Date("2026-01-05T20:00:00Z"),
};
const opts = { currency: "cad", timeZone: "America/Vancouver" };

describe("customer spreadsheet", () => {
  it("writes one row per customer, with local dates", () => {
    const csv = customersCsv([base], opts);
    expect(csv.startsWith("\uFEFFName,Phone,")).toBe(true);
    const [head, row] = parseCsv(csv);
    expect(head).toContain("Total spent (CAD)");
    expect(row).toEqual(["Zoë Lee", "+1 604 555 0101", "zoe@x.co", "1990-03-14", "1250", "3000", "4", "123.45", "5.00", "2026-12-22", "Yes", "vip, local", "Main St", "2026-01-05"]);
  });

  it("stops formulas, quotes awkward text and keeps phones as text", () => {
    const [, a, b] = parseCsv(customersCsv([{ ...base, name: '=HYPERLINK("http://x","hi")' }, { ...base, name: 'Lee, "Bo"' }], opts));
    expect(a[0]).toBe(`'=HYPERLINK("http://x","hi")`);
    expect(b[0]).toBe('Lee, "Bo"');
    expect(exportPhone("+919876543210")).toBe("+91 987 654 3210");
    expect(exportPhone("+12")).toBe("'+12");
    expect(exportPhone(null)).toBe("");
  });

  it("can be loaded back in, and unsubscribed people stay opted out", () => {
    const [head, ...rows] = parseCsv(customersCsv([base, { ...base, name: "Gone", phone: "+919876543210", email: null, unsubscribedAt: new Date() }], opts));
    expect(planImport(rows, guessMapping(head)).rows).toEqual([
      { name: "Zoë Lee", phone: "+16045550101", email: "zoe@x.co", birthday: "1990-03-14", points: 1250, optIn: true },
      { name: "Gone", phone: "+919876543210", email: null, birthday: "1990-03-14", points: 1250, optIn: false },
    ]);
  });

  it("holds every matching customer of this business only", async () => {
    const mk = async () => {
      const [o] = await db.insert(schema.organizations).values({ name: "Export", slug: `exp-${randomUUID()}` }).returning();
      return o.id;
    };
    const [mine, other] = [await mk(), await mk()];
    await db.insert(schema.customers).values([
      ...Array.from({ length: 250 }, (_, i) => ({ orgId: mine, name: `C${i}`, email: `c${i}@x.co`, visitCount: i < 3 ? 9 : 0 })),
      { orgId: other, name: "Not mine", email: "n@x.co" },
    ]);
    const all = await exportCustomers(mine);
    expect(all).toHaveLength(250);
    expect(all.some((r) => r.name === "Not mine")).toBe(false);
    expect(await exportCustomers(mine, { rules: { minVisits: 5 } })).toHaveLength(3);
    expect(await exportCustomers(mine, { q: "c249@" })).toHaveLength(1);
  });

  it("is for owners and all-store managers", () => {
    expect(canExportCustomers({ role: "owner", locationScope: null })).toBe(true);
    expect(canExportCustomers({ role: "manager", locationScope: null })).toBe(true);
    expect(canExportCustomers({ role: "manager", locationScope: "x" })).toBe(false);
    expect(canExportCustomers({ role: "staff", locationScope: null })).toBe(false);
  });
});
