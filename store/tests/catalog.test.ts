import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { mapShopifyProduct, type PrintfulMatch, type ShopifyProduct } from "@/server/catalog-import";
import { parseShopifyExport, saveImported } from "@/server/catalog";
import { resetDb } from "./helpers";

const variant = (id: number, size: string, price = "34.99") => ({
  id,
  title: size,
  option1: size,
  option2: null,
  option3: null,
  sku: `SKU-${id}`,
  price,
  compare_at_price: null,
  available: true,
  position: id,
});

const hoodie: ShopifyProduct = {
  id: 1,
  title: "Believe Hoodie",
  handle: "believe-hoodie",
  body_html: "<p>Soft.</p>",
  product_type: "Hoodies",
  tags: ["Motivational", "Hoodie"],
  options: [{ name: "Size", position: 1 }],
  images: [{ id: 9, src: "https://cdn.shopify.test/h.png", variant_ids: [] }],
  variants: [variant(11, "S", "65.50"), variant(12, "M", "65.50"), variant(13, "XXL", "68.50")],
};
const shilajit: ShopifyProduct = {
  ...hoodie,
  id: 2,
  title: "Pure Himalayan Shilajit",
  handle: "shilajit",
  product_type: "Wellness",
  tags: "Shilajit, Resin",
  variants: [variant(21, "30g", "45.00"), variant(22, "50g", "65.00")],
};
const signage: ShopifyProduct = { ...hoodie, id: 3, title: "SignageGeeks 1 screen", handle: "signage-1", product_type: "Subscription", tags: [], variants: [variant(31, "Monthly")] };

const pf = (shopifyVariantId: number, variantId: number): [string, PrintfulMatch] => [
  String(shopifyVariantId),
  {
    syncProductId: 500,
    syncVariantId: 9000 + shopifyVariantId,
    variantId,
    files: [
      { id: 1, type: "default", url: "https://files.cdn.printful.test/print.png", preview_url: null },
      { id: 2, type: "preview", url: null, preview_url: "https://files.cdn.printful.test/mockup.png" },
    ],
    options: [{ id: "embroidery_type", value: "flat" }],
  },
];
const printful = new Map([pf(11, 7001), pf(12, 7002)]);

describe("mapping Shopify + Printful products", () => {
  it("links each size to its Printful catalog variant and print files", () => {
    const m = mapShopifyProduct(hoodie, printful);
    expect(m.skip).toBe(false);
    expect(m.product).toMatchObject({ brand: "attire", fulfillment: "printful", visible: true, optionNames: ["Size"], productType: "Hoodies" });
    expect(m.variants[0]).toMatchObject({
      priceCents: 6550,
      printfulVariantId: 7001,
      printfulFiles: [{ type: "default", url: "https://files.cdn.printful.test/print.png" }],
      printfulOptions: [{ id: "embroidery_type", value: "flat" }],
      available: true,
    });
    // XXL isn't in Printful, so it can't be sold
    expect(m.variants[2]).toMatchObject({ printfulVariantId: null, available: false });
    expect(m.warnings).toHaveLength(1);
  });

  it("makes shilajit a hand-shipped WellnessGeeks product and skips signage plans", () => {
    const s = mapShopifyProduct(shilajit, printful);
    expect(s.product).toMatchObject({ brand: "wellness", fulfillment: "manual", visible: true, tags: ["Shilajit", "Resin"] });
    expect(s.variants.map((v) => v.priceCents)).toEqual([4500, 6500]);
    expect(mapShopifyProduct(signage, printful).skip).toBe(true);
  });
});

describe("saving the import", () => {
  beforeEach(resetDb);

  it("creates products once and updates them in place on re-import, keeping show/hide", async () => {
    const first = await saveImported([hoodie, shilajit, signage], printful);
    expect(first).toMatchObject({ created: 2, updated: 0, skipped: 1, printful: 1, manual: 1 });

    await db.update(schema.products).set({ visible: false }).where(eq(schema.products.handle, "believe-hoodie"));
    const second = await saveImported([{ ...hoodie, title: "Believe Hoodie v2" }, shilajit], printful);
    expect(second).toMatchObject({ created: 0, updated: 2 });

    const [p] = await db.select().from(schema.products).where(eq(schema.products.handle, "believe-hoodie"));
    expect(p).toMatchObject({ title: "Believe Hoodie v2", visible: false });
    const vs = await db.select().from(schema.variants).where(eq(schema.variants.productId, p.id));
    expect(vs).toHaveLength(3);
  });
});

describe("parseShopifyExport", () => {
  it("reads a products.json saved from the browser", () => {
    expect(parseShopifyExport('{"products":[{"id":1}]}')).toHaveLength(1);
  });
  it("explains a wrong file", () => {
    expect(() => parseShopifyExport("<html>")).toThrow(/products.json/);
    expect(() => parseShopifyExport('{"products":[]}')).toThrow(/No products/);
  });
});

describe("inferProductType", () => {
  it("keeps Shopify's type, otherwise guesses from the title", async () => {
    const { inferProductType } = await import("@/server/catalog-import");
    expect(inferProductType("Anything", "Hoodies")).toBe("Hoodies");
    expect(inferProductType("Holy Spirit Hoodie", "")).toBe("Hoodies");
    expect(inferProductType("AttireGeeks Original Crop Hoodie", "")).toBe("Cropped Hoodies");
    expect(inferProductType("Push Harder T-Shirt", null)).toBe("T-Shirts");
    expect(inferProductType("AttireGeeks Premium Polo", "")).toBe("Polo T-Shirts");
    expect(inferProductType("GC Herbal Himalayan Shilajit Resin", "")).toBe("Wellness");
    expect(inferProductType("Attiregeeks- Fanny Pack", "")).toBe("Accessories");
  });
});
