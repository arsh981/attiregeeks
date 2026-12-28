import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { copyToPrintful, pickProductType, syncFromPrintful, variantOptions } from "@/server/printful-sync";
import { splitSizeGuide } from "@/lib/size-guide";
import { resetDb } from "./helpers";

describe("variantOptions", () => {
  it("uses Printful's colour and size fields when present", () => {
    expect(variantOptions({ name: "x", color: "Black", size: "M" }, "Faith Hoodie")).toEqual({ color: "Black", size: "M" });
  });
  it("otherwise reads them from the variant name", () => {
    expect(variantOptions({ name: "Faith Hoodie - Black / M" }, "Faith Hoodie")).toEqual({ color: "Black", size: "M" });
    expect(variantOptions({ name: "Faith Cap - One size" }, "Faith Cap")).toEqual({ color: null, size: "One size" });
  });
});

describe("pickProductType", () => {
  it("reuses an existing category", () => {
    expect(pickProductType("Hoodie", ["Hoodies", "T-Shirts"])).toBe("Hoodies");
    expect(pickProductType("T-Shirt", ["Hoodies", "T-Shirts"])).toBe("T-Shirts");
    expect(pickProductType("Mug", ["Hoodies"])).toBe("Mug");
  });
});

describe("syncFromPrintful", () => {
  let price = "55.00";
  let withL = true;
  beforeEach(async () => {
    await resetDb();
    await db.insert(schema.products).values({ handle: "old-hoodie", title: "Old", productType: "Hoodies" });
    process.env.PRINTFUL_API_TOKEN = "pf_test";
    vi.stubGlobal("fetch", async (url: string) => {
      const path = new URL(url).pathname + new URL(url).search;
      const json = (result: unknown) => new Response(JSON.stringify({ code: 200, result }), { headers: { "content-type": "application/json" } });
      if (path.startsWith("/store/products?")) return json([{ id: 77, external_id: null, name: "Faith Hoodie" }]);
      if (path === "/store/products/77")
        return json({
          sync_product: { id: 77, external_id: null, name: "Faith Hoodie", thumbnail_url: "https://img.test/thumb.png" },
          sync_variants: [
            { id: 1, name: "Faith Hoodie - Black / M", retail_price: price, currency: "CAD", variant_id: 10779, sku: "A", files: [{ id: 5, type: "default", url: "https://files.test/print.png", preview_url: null }, { id: 6, type: "preview", url: null, preview_url: "https://img.test/black.png" }], options: [], product: { variant_id: 10779, product_id: 146 }, external_id: null },
            ...(withL
              ? [{ id: 2, name: "Faith Hoodie - Black / L", retail_price: price, currency: "CAD", variant_id: 10780, sku: "B", files: [{ id: 5, type: "default", url: "https://files.test/print.png", preview_url: null }], options: [], product: { variant_id: 10780, product_id: 146 }, external_id: null }]
              : []),
          ],
        });
      if (path === "/products/146") return json({ product: { id: 146, type_name: "Hoodie", description: "Soft.\n\nWarm & cosy." } });
      if (path === "/products/146/sizes?unit=inches,cm")
        return json({
          product_id: 146,
          available_sizes: ["M", "L"],
          size_tables: [
            { type: "measure_yourself", unit: "inches", measurements: [{ type_label: "Chest", values: [{ size: "M", min_value: "38", max_value: "41" }] }] },
            { type: "product_measure", unit: "inches", measurements: [{ type_label: "Length", values: [{ size: "M", value: "27" }, { size: "L", value: "28" }] }] },
          ],
        });
      return new Response("not found", { status: 404 });
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.PRINTFUL_API_TOKEN;
  });

  it("adds new products and updates them later without losing admin choices", async () => {
    expect(await syncFromPrintful()).toMatchObject({ created: 1, updated: 0 });
    const [p] = await db.select().from(schema.products).where(eq(schema.products.handle, "faith-hoodie"));
    expect(p).toMatchObject({ title: "Faith Hoodie", productType: "Hoodies", optionNames: ["Color", "Size"], visible: true, fulfillment: "printful" });
    expect(p.descriptionHtml).toMatch(/^<p>Soft.<\/p><p>Warm &amp; cosy.<\/p>/);
    expect(splitSizeGuide(p.descriptionHtml)).toEqual({
      html: "<p>Soft.</p><p>Warm &amp; cosy.</p>",
      guide: { inches: { columns: ["Length"], rows: [{ size: "M", values: ["27"] }, { size: "L", values: ["28"] }] }, cm: null },
    });
    const vs = await db.select().from(schema.variants).where(eq(schema.variants.productId, p.id));
    expect(vs.map((v) => [v.title, v.priceCents, v.printfulVariantId])).toEqual([
      ["Black / M", 5500, 10779],
      ["Black / L", 5500, 10780],
    ]);
    expect(vs[0].printfulFiles).toEqual([{ type: "default", url: "https://files.test/print.png" }]);

    await db.update(schema.products).set({ visible: false, productType: "Graphic Hoodies" }).where(eq(schema.products.id, p.id));
    const mId = vs[0].id;
    price = "60.00";
    withL = false;
    expect(await syncFromPrintful()).toMatchObject({ created: 0, updated: 1 });
    const [p2] = await db.select().from(schema.products).where(eq(schema.products.id, p.id));
    expect(p2).toMatchObject({ visible: false, productType: "Graphic Hoodies" });
    const vs2 = await db.select().from(schema.variants).where(eq(schema.variants.productId, p.id));
    expect(vs2.find((v) => v.id === mId)?.priceCents).toBe(6000);
    expect(vs2.find((v) => v.title === "Black / L")?.available).toBe(false);
  });
});

describe("Printful order body", () => {
  const item = (garmentColour: string) => ({
    externalId: "x",
    variantId: 15873,
    quantity: 1,
    name: "Tee",
    retailPriceCents: 2000,
    options: [],
    garmentColour,
    files: [
      { type: "front_dtf", id: 879132097 },
      { type: "label_inside_dtf", id: 879139489 },
      { type: "preview", id: 1 },
    ],
  });
  const body = async (colour: string) => {
    const { buildPrintfulOrder } = await import("@/server/printful");
    return buildPrintfulOrder({
      externalId: "1005",
      currency: "cad",
      address: { name: "A", line1: "1 St", city: "Surrey", state: "BC", country: "CA", postalCode: "V3S 0A1" },
      items: [item(colour)],
    });
  };

  it("swaps the designer neck label for the white logo on dark shirts and drops previews", async () => {
    expect((await body("Purple")).items[0].files).toEqual([
      { type: "front_dtf", id: 879132097 },
      { type: "label_inside_dtf", id: 659919572, options: [{ id: "template_type", value: "native" }] },
    ]);
  });
  it("uses the black logo on light shirts", async () => {
    expect((await body("White")).items[0].files[1]).toEqual({ type: "label_inside_dtf", id: 660254825, options: [{ id: "template_type", value: "native" }] });
    expect((await body("Daisy")).items[0].files[1]).toEqual({ type: "label_inside_dtf", id: 660254825, options: [{ id: "template_type", value: "native" }] });
  });
  it("can turn the label off", async () => {
    vi.stubEnv("PRINTFUL_LABEL_WHITE_FILE_ID", "off");
    expect((await body("Black")).items[0].files).toEqual([{ type: "front_dtf", id: 879132097 }]);
    vi.unstubAllEnvs();
  });
});

describe("copyToPrintful", () => {
  let posted: { sync_product: Record<string, unknown>; sync_variants: Record<string, unknown>[] }[] = [];
  let storeIds: number[] = [];
  let refuse: (file: { type: string; options?: unknown[] }) => boolean = () => false;
  beforeEach(async () => {
    await resetDb();
    posted = [];
    storeIds = [];
    refuse = () => false;
    process.env.PRINTFUL_API_TOKEN = "pf_test";
    vi.stubGlobal("fetch", async (url: string, init?: { method?: string; body?: string }) => {
      const path = new URL(url).pathname + new URL(url).search;
      const json = (result: unknown) => new Response(JSON.stringify({ code: 200, result }), { headers: { "content-type": "application/json" } });
      if (path.startsWith("/store/products?")) return json(storeIds.map((id) => ({ id, external_id: null, name: "x" })));
      if (path === "/store/products" && init?.method === "POST") {
        const body = JSON.parse(init.body!);
        if (body.sync_variants.some((v: { files: { type: string }[] }) => v.files.some(refuse)))
          return new Response(JSON.stringify({ code: 400, error: { message: "Unsupported file type: label_inside" } }), { status: 400 });
        posted.push(body);
        const id = 900 + posted.length;
        storeIds.push(id);
        return json({ id, external_id: body.sync_product.external_id, name: body.sync_product.name });
      }
      const m = path.match(/^\/store\/products\/(\d+)$/);
      if (m) {
        const body = posted[Number(m[1]) - 901];
        return json({ sync_product: { id: Number(m[1]) }, sync_variants: body.sync_variants.map((v, i) => ({ id: 5000 + i, external_id: v.external_id })) });
      }
      return new Response("not found", { status: 404 });
    });
    const [p] = await db
      .insert(schema.products)
      .values({ handle: "faith-tee", title: "Faith Tee", fulfillment: "printful", optionNames: ["Color", "Size"], images: ["/media/products/tee.png"], printfulSyncProductId: "123" })
      .returning();
    await db.insert(schema.variants).values([
      { productId: p.id, title: "Black / M", options: ["Black", "M"], priceCents: 3499, printfulVariantId: 4012, printfulFiles: [{ type: "front_dtf", id: 11 }, { type: "label_inside_dtf", id: 12 }], position: 1 },
      { productId: p.id, title: "Black / L", options: ["Black", "L"], priceCents: 3499, printfulVariantId: 4013, printfulFiles: [{ type: "front_dtf", id: 11 }], position: 2, available: false },
    ]);
    await db.insert(schema.products).values({ handle: "shilajit", title: "Shilajit", fulfillment: "manual" });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.PRINTFUL_API_TOKEN;
  });

  it("copies printful products once and links them for later syncs", async () => {
    expect(await copyToPrintful(15, "https://shop.test")).toEqual({ copied: 1, left: 0, failed: [], noLabel: [] });
    expect(posted).toHaveLength(1);
    expect(posted[0].sync_product).toMatchObject({ name: "Faith Tee", thumbnail: "https://shop.test/media/products/tee.png" });
    expect(posted[0].sync_variants).toEqual([
      expect.objectContaining({
        variant_id: 4012,
        retail_price: "34.99",
        files: [{ type: "front_dtf", id: 11 }, { type: "label_inside_dtf", id: 659919572, options: [{ id: "template_type", value: "native" }] }],
      }),
    ]);
    const [p] = await db.select().from(schema.products).where(eq(schema.products.handle, "faith-tee"));
    expect(p.printfulSyncProductId).toBe("901");
    const vs = await db.select().from(schema.variants).where(eq(schema.variants.productId, p.id));
    expect(vs.find((v) => v.title === "Black / M")?.printfulSyncVariantId).toBe("5000");

    expect(await copyToPrintful(15, "https://shop.test")).toEqual({ copied: 0, left: 0, failed: [], noLabel: [] });
    expect(posted).toHaveLength(1);
  });

  const useDtgLabel = () => db.update(schema.variants).set({ printfulFiles: [{ type: "default", id: 11 }, { type: "label_inside", id: 12 }] }).where(eq(schema.variants.title, "Black / M"));

  it("uses Printful's own label template when the saved neck label is refused", async () => {
    await useDtgLabel();
    refuse = (f) => f.type === "label_inside" && !f.options;
    expect(await copyToPrintful(15, "https://shop.test")).toEqual({ copied: 1, left: 0, failed: [], noLabel: [] });
    expect(posted[0].sync_variants[0].files).toEqual([{ type: "default", id: 11 }, { type: "label_inside", id: 659919572, options: [{ id: "template_type", value: "native" }] }]);
  });

  it("copies the product without a neck label when Printful takes none", async () => {
    await useDtgLabel();
    refuse = (f) => f.type === "label_inside";
    expect(await copyToPrintful(15, "https://shop.test")).toEqual({ copied: 1, left: 0, failed: [], noLabel: ["Faith Tee"] });
    expect(posted[0].sync_variants[0].files).toEqual([{ type: "default", id: 11 }]);
  });

  it("keeps the saved label when Printful accepts it", async () => {
    await useDtgLabel();
    await copyToPrintful(15, "https://shop.test");
    expect(posted[0].sync_variants[0].files).toEqual([{ type: "default", id: 11 }, { type: "label_inside", id: 12 }]);
  });
});
