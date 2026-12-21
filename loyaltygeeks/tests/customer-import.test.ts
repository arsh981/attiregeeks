import { beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { cleanPhone, findHeaderRow, guessMapping, parseBirthday, parseCsv, parsePoints, planImport, type ImportRow } from "@/lib/customer-import";
import { importCustomers } from "@/server/customer-import";
import { applyPoints, upsertCustomer } from "@/server/customers";

describe("reading the file", () => {
  it("parses quotes, line breaks in cells, CRLF, BOM and other separators", () => {
    expect(parseCsv('\uFEFFName,Note\r\n"Lee, Bo","says ""hi""\nthere"\r\n\r\nAnn,\r\n')).toEqual([["Name", "Note"], ["Lee, Bo", 'says "hi"\nthere'], ["Ann", ""]]);
    expect(parseCsv("a;b\n1;2")).toEqual([["a", "b"], ["1", "2"]]);
    expect(parseCsv("")).toEqual([]);
  });

  it("finds the header under a title and matches columns", () => {
    const rows = parseCsv("Customer report\nFirst Name,Last Name,Email Address,Phone Number,Total Points Earned,Points Balance,DOB\nA,B,a@b.co,6045550101,900,10,");
    expect(findHeaderRow(rows)).toBe(1);
    expect(guessMapping(rows[1])).toEqual({ firstName: 0, lastName: 1, email: 2, phone: 3, points: 5, birthday: 6 });
  });

  it("cleans single values", () => {
    expect(parsePoints("1,250 pts")).toBe(1250);
    expect(parsePoints("")).toBe(0);
    expect(parsePoints("-5")).toBe(0);
    expect(parsePoints("gold")).toBeNull();
    expect(cleanPhone("(604) 555-0101")).toBe("+16045550101");
    expect(cleanPhone("1.60456E+10")).toBeNull();
    expect(cleanPhone("555-0101")).toBeNull();
    expect(parseBirthday("1990-03-14")).toBe("1990-03-14");
    expect(parseBirthday("03/14/1990")).toBe("1990-03-14");
    expect(parseBirthday("02/30/1990")).toBeNull();
  });

  it("converts points, merges repeats and lists what is left out", () => {
    const map = { name: 0, phone: 1, email: 2, points: 3, birthday: 4, optIn: 5 };
    const p = planImport(
      [
        ["Ann", "6045550101", "fam@x.co", "100", "25/12/1990", "yes"],
        ["Ann B", "+1 604 555 0101", "", "250", "", ""],
        ["Kid", "6045550102", "fam@x.co", "5", "01/02/2010", ""],
        ["Nobody", "", "", "50", "", ""],
        ["Bad", "6045550103", "", "lots", "", ""],
      ],
      map,
      10,
    );
    expect(p.rows).toEqual([
      { name: "Ann", phone: "+16045550101", email: "fam@x.co", birthday: "1990-12-25", points: 2500, optIn: true },
      { name: "Kid", phone: "+16045550102", email: null, birthday: "2010-02-01", points: 50, optIn: false },
    ]);
    expect(p).toMatchObject({ duplicates: 1, totalPoints: 2550 });
    expect(p.skipped.map((s) => s.line)).toEqual([4, 5]);
  });
});

describe("saving customers", () => {
  let orgId: string;
  const row = (r: Partial<ImportRow>): ImportRow => ({ name: null, phone: null, email: null, birthday: null, points: 0, optIn: false, ...r });
  const all = () => db.select().from(schema.customers).where(eq(schema.customers.orgId, orgId));
  const ledger = () => db.select().from(schema.pointsTransactions).where(eq(schema.pointsTransactions.orgId, orgId));

  beforeEach(async () => {
    const [o] = await db.insert(schema.organizations).values({ name: "Import Cafe", slug: `imp-${randomUUID()}` }).returning();
    orgId = o.id;
  });

  it("creates customers with a ledger entry, and running it again changes nothing", async () => {
    const rows = [row({ name: "Ann", phone: "+16045550101", points: 1200, birthday: "1990-03-14" }), row({ email: "bo@x.co" })];
    expect(await importCustomers(orgId, rows, { source: "Perk Power" })).toEqual({ created: 2, matched: 0, pointsAdded: 1200, alreadyImported: 0 });
    expect(await importCustomers(orgId, rows, { source: "perkpower" })).toEqual({ created: 0, matched: 2, pointsAdded: 0, alreadyImported: 1 });
    expect((await all()).find((c) => c.name === "Ann")).toMatchObject({ pointsBalance: 1200, lifetimePoints: 1200, birthday: "1990-03-14", marketingOptIn: false });
    expect(await ledger()).toMatchObject([{ points: 1200, type: "adjust", note: "Imported balance from Perk Power" }]);
  });

  it("can't double balances when two imports run at once", async () => {
    const rows = [row({ phone: "+16045550101", points: 100 })];
    await Promise.all([importCustomers(orgId, rows), importCustomers(orgId, rows)]);
    expect(await all()).toMatchObject([{ pointsBalance: 100 }]);
  });

  it("adds to an existing balance, keeps details and respects unsubscribes", async () => {
    const c = await upsertCustomer(db, orgId, { name: "Ann", phone: "6045550101" });
    await db.transaction((tx) => applyPoints(tx, { orgId, customerId: c.id, points: 50, type: "earn" }));
    await db.update(schema.customers).set({ unsubscribedAt: new Date() }).where(eq(schema.customers.id, c.id));
    await importCustomers(orgId, [row({ name: "Other", phone: "+16045550101", email: "ann@x.co", points: 100, optIn: true })]);
    expect(await all()).toMatchObject([{ name: "Ann", email: "ann@x.co", pointsBalance: 150, marketingOptIn: false }]);
  });

  it("keeps people who share an email apart", async () => {
    await upsertCustomer(db, orgId, { name: "Ann", phone: "6045550101", email: "fam@x.co" });
    await importCustomers(orgId, [row({ name: "Kid", phone: "+16045550102", email: "fam@x.co", points: 5 })]);
    expect((await all()).find((c) => c.name === "Kid")).toMatchObject({ email: null, pointsBalance: 5 });
  });

  it("stays inside one business and rejects bad balances", async () => {
    const [other] = await db.insert(schema.organizations).values({ name: "Other", slug: `oth-${randomUUID()}` }).returning();
    await upsertCustomer(db, other.id, { name: "Theirs", phone: "6045550101" });
    expect((await importCustomers(orgId, [row({ phone: "+16045550101", points: 9 })])).created).toBe(1);
    await expect(importCustomers(orgId, [row({ phone: "+16045550102", points: -1 })])).rejects.toThrow();
    await expect(importCustomers(orgId, [row({ phone: "+16045550102", points: 1.5 })])).rejects.toThrow();
  });
});
