import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { parseCsv } from "@/lib/customer-import";
import {
  cleanImportItem,
  findMenuHeader,
  guessMenuMapping,
  matchExisting,
  MENU_TEMPLATE,
  parseMenuPrice,
  planCloverMenu,
  planMenuFile,
  type CloverItem,
  type MenuImportItem,
} from "@/lib/menu-import";
import { formatOptions, parseOptions } from "@/lib/menu-options";
import { sealToken } from "@/server/clover";
import { importMenuItems, loadCloverMenu } from "@/server/menu-import";
import { createBusiness } from "@/server/onboarding";

const file = (csv: string) => {
  const rows = parseCsv(csv);
  const h = findMenuHeader(rows);
  return planMenuFile(rows[h], rows.slice(h + 1), guessMenuMapping(rows[h]));
};
const el = <T>(...elements: T[]) => ({ elements });

const LATTE: CloverItem = {
  name: "Latte",
  price: 500,
  priceType: "FIXED",
  categories: el({ name: "Drinks", sortOrder: 2 }),
  modifierGroups: el(
    { name: "Size", minRequired: 1, maxAllowed: 1, modifiers: el({ name: "Small", price: 0 }, { name: "Large", price: 100 }) },
    { name: "Add: extras", minRequired: 0, maxAllowed: 1, modifiers: el({ name: "Oat, barista", price: 75 }, { name: "Shot + foam", price: 100 }, { name: "Gone", price: 1, available: false }) },
  ),
};

describe("clover menu", () => {
  it("maps items, sizes and extras, in Clover's category order", () => {
    const { items, skipped } = planCloverMenu([
      LATTE,
      { name: "Soup", price: 800, priceType: "FIXED", categories: el({ name: "Starters", sortOrder: 1 }) },
      { name: "Old", price: 1, deleted: true },
      { name: "Soup", price: 900, categories: el({ name: "Starters", sortOrder: 1 }) },
    ]);
    expect(items.map((i) => i.name)).toEqual(["Soup", "Latte"]);
    expect(skipped).toHaveLength(1);
    const latte = items[1];
    expect(latte).toMatchObject({ priceCents: 500, category: "Drinks", active: true });
    expect(latte.options).toEqual([
      { name: "Size", pickOne: true, choices: [{ name: "Small", priceCents: 0 }, { name: "Large", priceCents: 100 }] },
      { name: "Add - extras", pickOne: false, choices: [{ name: "Oat / barista", priceCents: 75 }, { name: "Shot & foam", priceCents: 100 }] },
    ]);
    expect(latte.notes.join()).toContain("allows up to 1 on Clover");
    // The owner can still edit them as text.
    expect(parseOptions(formatOptions(latte.options))).toEqual(latte.options);
  });

  it("never puts items without a set price on sale", () => {
    const { items } = planCloverMenu([
      { name: "A open", price: 0, priceType: "VARIABLE" },
      { name: "B by weight", price: 300, priceType: "PER_UNIT" },
      { name: "C free", price: 0, priceType: "FIXED" },
      { name: "D sized", price: 0, priceType: "FIXED", modifierGroups: el({ name: "Size", minRequired: 1, maxAllowed: 1, modifiers: el({ name: "S", price: 400 }, { name: "L", price: 600 }) }) },
      { name: "E hidden", price: 300, priceType: "FIXED", hidden: true },
      { name: "F sold out", price: 300, priceType: "FIXED", available: false },
      { name: "G discount", price: 300, priceType: "FIXED", modifierGroups: el({ name: "X", modifiers: el({ name: "No bun", price: -50 }) }) },
    ]);
    expect(items.map((i) => i.active)).toEqual([false, false, false, true, false, false, true]);
    expect(items[6].options).toEqual([]);
    expect(items[6].notes.join()).toContain("No bun");
  });
});

describe("menu files", () => {
  it("reads prices", () => {
    expect(["$4.50", "4,50", "1,234.00", "1,234", "CA$ 7", ".5"].map(parseMenuPrice)).toEqual([450, 450, 123400, 123400, 700, 50]);
    expect(["", "Variable"].map(parseMenuPrice)).toEqual([null, null]);
    expect(["abc", "-3", "4.5.1"].map(parseMenuPrice)).toEqual([undefined, undefined, undefined]);
  });

  it("reads a Square export: variations become sizes", () => {
    const { items } = file(
      [
        "Token,Item Name,Variation Name,SKU,Description,Categories,Reporting Category,Price,Archived,Modifier Set - Milk",
        "T1,Latte,Large,,Hot,Drinks > Coffee,Drinks,6.00,N,Y",
        "T2,Latte,Small,,Hot,Drinks > Coffee,Drinks,5.00,N,Y",
        "T3,Cookie,Regular,,,Bakery,Bakery,3.00,Y,",
        "T4,Donation,Regular,,,,,Variable,N,",
      ].join("\n"),
    );
    expect(items[0]).toMatchObject({ name: "Latte", priceCents: 500, category: "Coffee", description: "Hot", active: true });
    expect(items[0].options).toEqual([{ name: "Size", pickOne: true, choices: [{ name: "Large", priceCents: 100 }, { name: "Small", priceCents: 0 }] }]);
    expect(items[0].notes.join()).toContain("Milk");
    expect(items[1]).toMatchObject({ name: "Cookie", options: [], active: false });
    expect(items[2]).toMatchObject({ name: "Donation", priceCents: 0, active: false });
  });

  it("reads a Shopify export, old and new headers", () => {
    const old = file(
      [
        "Handle,Title,Body (HTML),Vendor,Product Category,Type,Option1 Name,Option1 Value,Option2 Name,Option2 Value,Variant Price,Variant Compare At Price,Image Src,Status",
        'tea,Tea,"<p>Loose &amp; fresh</p>",V,Food > Tea,Drinks,Size,S,Kind,Green,4.00,9.00,a.jpg,active',
        "tea,,,,,,,L,,Green,5.50,,b.jpg,",
        "tea,,,,,,,,,,,,c.jpg,",
        "bun,Bun,,V,,Bakery,Title,Default Title,,,2.00,,,draft",
      ].join("\n"),
    ).items;
    expect(old[0]).toMatchObject({ name: "Tea", description: "Loose & fresh", category: "Drinks", priceCents: 400 });
    expect(old[0].options[0].choices).toEqual([{ name: "S / Green", priceCents: 0 }, { name: "L / Green", priceCents: 150 }]);
    expect(old[0].notes).toEqual([]);
    expect(old[1]).toMatchObject({ name: "Bun", options: [], active: false });
    const now = file("Title,URL handle,Description,Type,Option1 name,Option1 value,Price,Price / International,Compare-at price\nTea,tea,,Drinks,Size,S,4.00,8.00,9.00\n,tea,,,,L,5.00,,");
    expect(now.items[0]).toMatchObject({ name: "Tea", category: "Drinks", priceCents: 400 });
  });

  it("leaves out Toast's modifier rows, and rows it can't read", () => {
    const { items, skipped } = file("Entity type,Name,Price,Menu group(s)\nMENU_ITEM,Burger,12.00,Mains\nMODIFIER,Cheese,1.00,\nMENU_ITEM,Fries,lots,Sides\nMENU_ITEM,,3.00,Sides");
    expect(items.map((i) => [i.name, i.category])).toEqual([["Burger", "Mains"]]);
    expect(skipped.map((s) => s.reason)).toEqual(["No name", 'Price "lots" isn\'t a number']);
  });

  it("reads our own example file", () => {
    const { items, skipped } = file(MENU_TEMPLATE);
    expect(skipped).toEqual([]);
    expect(items.map((i) => [i.name, i.priceCents, i.options.map((o) => o.name), i.notes])).toEqual([
      ["Iced latte", 525, ["Size", "Extras"], []],
      ["Butter chicken", 1795, [], []],
    ]);
  });
});

it("matches items already on the menu", () => {
  const existing = [
    { id: "1", name: "Naan", category: "Breads" },
    { id: "2", name: "Rice", category: "Sides" },
  ];
  const m = (...items: [string, string | null][]) => matchExisting(items.map(([name, category]) => ({ name, category })), existing);
  expect(m(["naan ", "breads"], ["Rice", "Extras"])).toEqual(["1", "2"]);
  expect(m(["Naan", "Breads"], ["Naan", "Combos"])).toEqual(["1", null]);
});

describe("saving", () => {
  const business = () =>
    createBusiness({ businessName: "Menu Cafe", locationName: "Main", ownerName: "M", email: `menu-${randomUUID()}@test.dev`, password: "password123" });
  const item = (over: Partial<MenuImportItem>): MenuImportItem => ({ name: "Tea", description: null, priceCents: 300, category: "Drinks", options: [], active: true, notes: [], ...over });
  const menu = async (orgId: string) => db.select().from(schema.menuItems).where(eq(schema.menuItems.orgId, orgId)).orderBy(schema.menuItems.name);
  const add = (item: MenuImportItem) => ({ item, matchId: null });

  it("adds once, then only updates when asked", async () => {
    const { org } = await business();
    const rows = [add(item({})), add(item({ name: "Scone", category: "drinks", options: parseOptions("Extras: Jam +1.00") }))];
    expect(await importMenuItems(org.id, rows, { update: false })).toEqual({ added: 2, updated: 0, kept: 0 });
    expect(await importMenuItems(org.id, rows, { update: false })).toEqual({ added: 0, updated: 0, kept: 2 });
    expect(await db.select().from(schema.menuCategories).where(eq(schema.menuCategories.orgId, org.id))).toHaveLength(1);

    const [scone] = await menu(org.id);
    await db.update(schema.menuItems).set({ active: false }).where(eq(schema.menuItems.id, scone.id));
    const again = [{ item: item({ name: "Scone", priceCents: 450 }), matchId: scone.id }];
    expect(await importMenuItems(org.id, again, { update: false })).toEqual({ added: 0, updated: 0, kept: 1 });
    expect(await importMenuItems(org.id, again, { update: true })).toEqual({ added: 0, updated: 1, kept: 0 });
    // New price; stays hidden; choices typed here aren't wiped. An unpriced import never makes it free.
    expect((await menu(org.id))[0]).toMatchObject({ priceCents: 450, active: false, options: scone.options });
    await importMenuItems(org.id, [{ item: item({ name: "Scone", priceCents: 0 }), matchId: scone.id }], { update: true });
    expect((await menu(org.id))[0].priceCents).toBe(450);
  });

  it("can't touch another business's items, and rejects bad ones", async () => {
    const a = await business();
    const b = await business();
    await importMenuItems(a.org.id, [add(item({}))], { update: false });
    const [theirs] = await menu(a.org.id);
    await importMenuItems(b.org.id, [{ item: item({ priceCents: 1 }), matchId: theirs.id }], { update: true });
    expect((await menu(a.org.id))[0].priceCents).toBe(300);
    expect(cleanImportItem(item({ priceCents: -5 }))).toBeNull();
    expect(cleanImportItem(item({ priceCents: 0 }))!.active).toBe(false);
    await expect(importMenuItems(b.org.id, [add(item({ name: " " }))], { update: false })).rejects.toThrow();
  });
});

describe("reading from Clover", () => {
  beforeAll(() => {
    process.env.CLOVER_APP_ID = "TESTAPP";
    process.env.CLOVER_APP_SECRET = "test-secret";
  });
  afterEach(() => vi.unstubAllGlobals());

  const connect = async (expires: Date | null) => {
    const { org, loc } = await createBusiness({ businessName: "C", locationName: "Main", ownerName: "C", email: `cm-${randomUUID()}@test.dev`, password: "password123" });
    await db.insert(schema.cloverConnections).values({
      orgId: org.id,
      locationId: loc.id,
      merchantId: `M${randomUUID().slice(0, 8)}`,
      accessToken: await sealToken("old"),
      accessTokenExpiresAt: expires,
      refreshToken: await sealToken("refresh"),
    });
    return { org, loc };
  };

  it("reads every page, refreshing the login only once", async () => {
    const { org, loc } = await connect(new Date(0));
    let refreshes = 0;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      const u = new URL(url);
      if (u.pathname.endsWith("/refresh")) {
        refreshes++;
        return Response.json({ access_token: "new", refresh_token: "refresh2" });
      }
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer new");
      const offset = Number(u.searchParams.get("offset"));
      const n = offset === 0 ? Number(u.searchParams.get("limit")) : 3;
      return Response.json({ elements: Array.from({ length: n }, (_, i) => ({ name: `Item ${offset + i}`, price: 100, priceType: "FIXED" })) });
    });
    expect((await loadCloverMenu(org.id, loc.id)).items).toHaveLength(203);
    expect(refreshes).toBe(1);
  });

  it("explains a missing permission", async () => {
    const { org, loc } = await connect(null);
    vi.stubGlobal("fetch", async () => new Response("no", { status: 401 }));
    await expect(loadCloverMenu(org.id, loc.id)).rejects.toThrow("uninstall LoyaltyGeeks and install it again");
    await expect(loadCloverMenu(org.id, randomUUID())).rejects.toThrow("isn't connected");
  });
});
