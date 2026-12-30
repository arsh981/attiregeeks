import "server-only";
import { and, asc, eq, inArray, isNotNull, notLike, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Brand } from "@/lib/brand";
import { isColourOption } from "@/lib/storefront";
import { inferProductType, mapShopifyProduct, type PrintfulMatch, type ShopifyProduct } from "./catalog-import";
import { getSyncProduct, listSyncProducts } from "./printful";

/** Rows imported before shilajit was always tagged WellnessGeeks still say "attire"; keep them off the main store anyway. */
const noShilajit = (brands: Brand[]) => (brands.includes("wellness") ? undefined : notLike(schema.products.title, "%hilajit%"));

let repaired = false;
/**
 * Products imported before categories were guessed from titles have no type, and shilajit could be
 * filed under AttireGeeks. Fix those rows once per server start so nobody has to re-run the import.
 */
async function repairOldImports() {
  if (repaired) return;
  repaired = true;
  try {
    const rows = await db.select({ id: schema.products.id, title: schema.products.title, type: schema.products.productType, brand: schema.products.brand }).from(schema.products);
    for (const r of rows) {
      const type = inferProductType(r.title, r.type);
      const wellness = /shilajit/i.test(r.title) && r.brand !== "wellness";
      if (type === r.type && !wellness) continue;
      await db
        .update(schema.products)
        .set(wellness ? { productType: type, brand: "wellness", fulfillment: "manual" } : { productType: type })
        .where(eq(schema.products.id, r.id));
    }
  } catch (e) {
    repaired = false;
    console.error("repairOldImports failed", e);
  }
}

export async function listProducts(brands: Brand[], productType?: string) {
  await repairOldImports();
  return db
    .select()
    .from(schema.products)
    .where(
      and(
        eq(schema.products.visible, true),
        inArray(schema.products.brand, brands),
        noShilajit(brands),
        productType ? eq(schema.products.productType, productType) : undefined,
      ),
    )
    .orderBy(asc(schema.products.sortOrder), asc(schema.products.title));
}

/**
 * Each product's colours with their photo, in the shop's order. Products without colours get their first photo.
 * Pass the few products needed, or leave ids out for all of them (the admin's picker).
 */
export async function colourPhotos(products: { id: string; optionNames: string[]; images: string[] }[], ids?: string[]) {
  const rows = await db
    .select({ productId: schema.variants.productId, options: sql<string>`min(${schema.variants.options})`, photo: schema.variants.imageUrl })
    .from(schema.variants)
    .where(and(isNotNull(schema.variants.imageUrl), ids ? inArray(schema.variants.productId, ids) : undefined))
    .groupBy(schema.variants.productId, schema.variants.imageUrl)
    .orderBy(sql`min(${schema.variants.position})`);
  const byId = new Map(products.map((p) => [p.id, p]));
  const out = new Map<string, { colour: string; photo: string }[]>();
  for (const r of rows) {
    const index = byId.get(r.productId)?.optionNames.findIndex(isColourOption) ?? -1;
    if (index < 0 || !r.photo) continue;
    const list = out.get(r.productId) ?? [];
    const colour = (JSON.parse(r.options) as string[])[index];
    if (colour && !list.some((c) => c.colour === colour)) out.set(r.productId, [...list, { colour, photo: r.photo }]);
  }
  for (const p of products) if (!out.has(p.id) && p.images[0]) out.set(p.id, [{ colour: "", photo: p.images[0] }]);
  return out;
}

/**
 * Newest launches first. A design made by the daily bot launches when it's approved (it may have
 * waited as a hidden draft for days); everything else when it was added to the shop.
 */
export async function newestFirst<T extends { id: string; createdAt: Date }>(products: T[]): Promise<T[]> {
  const approved = await db
    .select({ productId: schema.designDrafts.productId, at: schema.designDrafts.decidedAt })
    .from(schema.designDrafts)
    .where(eq(schema.designDrafts.status, "approved"));
  const launched = new Map(approved.map((d) => [d.productId, d.at]));
  const time = (p: T) => (launched.get(p.id) ?? p.createdAt).getTime();
  return [...products].sort((a, b) => time(b) - time(a));
}

export async function getProduct(handle: string, brands: Brand[]) {
  const [product] = await db
    .select()
    .from(schema.products)
    .where(and(eq(schema.products.handle, handle), eq(schema.products.visible, true), inArray(schema.products.brand, brands), noShilajit(brands)));
  if (!product) return null;
  const variants = await db
    .select()
    .from(schema.variants)
    .where(eq(schema.variants.productId, product.id))
    .orderBy(asc(schema.variants.position));
  return { product, variants };
}

/** Lowest and highest available price per product, for product cards. */
export async function priceRanges(productIds: string[]) {
  const m = new Map<string, { min: number; max: number }>();
  // D1 allows at most 100 bound parameters per query.
  for (let i = 0; i < productIds.length; i += 90) {
    const rows = await db
      .select({ productId: schema.variants.productId, price: schema.variants.priceCents })
      .from(schema.variants)
      .where(and(inArray(schema.variants.productId, productIds.slice(i, i + 90)), eq(schema.variants.available, true)));
    for (const r of rows) {
      const cur = m.get(r.productId);
      m.set(r.productId, { min: Math.min(cur?.min ?? Infinity, r.price), max: Math.max(cur?.max ?? -Infinity, r.price) });
    }
  }
  return m;
}

/** Lowest price per product. */
export async function fromPrices(productIds: string[]) {
  const ranges = await priceRanges(productIds);
  return new Map([...ranges].map(([id, r]) => [id, r.min]));
}

export async function productTypes(brands: Brand[]) {
  await repairOldImports();
  const rows = await db
    .selectDistinct({ t: schema.products.productType })
    .from(schema.products)
    .where(and(eq(schema.products.visible, true), inArray(schema.products.brand, brands), noShilajit(brands)));
  return rows.map((r) => r.t).filter(Boolean).sort();
}

async function fetchShopifyProducts(storeUrl: string) {
  const base = storeUrl.replace(/\/$/, "");
  const all: ShopifyProduct[] = [];
  for (let page = 1; page <= 20; page++) {
    const res = await fetch(`${base}/products.json?limit=250&page=${page}`, {
      cache: "no-store",
      headers: {
        Accept: "application/json",
        "User-Agent": "Mozilla/5.0 (compatible; AttireGeeksImport/1.0)",
      },
    });
    if (!res.ok)
      throw new Error(
        `Couldn't read ${base}/products.json (${res.status}). Shopify sometimes blocks servers: open ${base}/products.json?limit=250 in your browser, save the page as a file, and upload it in the "Shopify products file" box instead.`,
      );
    const { products } = (await res.json()) as { products: ShopifyProduct[] };
    all.push(...products);
    if (products.length < 250) break;
  }
  return all;
}

async function fetchPrintfulMatches(storeId: string | null) {
  const matches = new Map<string, PrintfulMatch>();
  for (const p of await listSyncProducts(storeId)) {
    const { sync_variants } = await getSyncProduct(storeId, p.id);
    for (const v of sync_variants) {
      if (!v.external_id) continue;
      matches.set(String(v.external_id), {
        syncProductId: p.id,
        syncVariantId: v.id,
        variantId: v.variant_id,
        files: v.files,
        options: v.options ?? [],
      });
    }
  }
  return matches;
}

/**
 * One-time (re-runnable) import: products, descriptions, prices and photos from
 * the live Shopify store's public product feed, linked to their Printful
 * products in the Shopify-connected Printful store. Re-running updates
 * products in place and never changes whether a product is shown.
 */
/** Reads a products.json saved from the browser ({ "products": [...] }). */
export function parseShopifyExport(text: string): ShopifyProduct[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("That file isn't the products.json page. Open the address in your browser, and save it with Ctrl+S / Cmd+S.");
  }
  const products = (data as { products?: unknown })?.products;
  if (!Array.isArray(products) || !products.length) throw new Error("No products found in that file.");
  return products as ShopifyProduct[];
}

export async function importCatalog(opts: { shopifyUrl: string; printfulStoreId: string | null; shopifyProducts?: ShopifyProduct[] }) {
  // Several Printful stores can be linked to the same Shopify shop (e.g. "Canada" and "Worldwide"):
  // a comma-separated list reads them all.
  const storeIds = (opts.printfulStoreId ?? "").split(/[\s,]+/).filter(Boolean);
  const [shopify, ...perStore] = await Promise.all([
    opts.shopifyProducts ?? fetchShopifyProducts(opts.shopifyUrl),
    ...(storeIds.length ? storeIds : [null]).map((id) => fetchPrintfulMatches(id)),
  ]);
  const printful = new Map<string, PrintfulMatch>();
  for (const m of perStore) for (const [k, v] of m) if (!printful.has(k)) printful.set(k, v);
  return saveImported(shopify, printful);
}

export async function saveImported(shopify: ShopifyProduct[], printful: Map<string, PrintfulMatch>) {
  const summary = { created: 0, updated: 0, skipped: 0, printful: 0, manual: 0, warnings: [] as string[] };
  for (const [i, sp] of shopify.entries()) {
    const mapped = mapShopifyProduct(sp, printful, i);
    if (mapped.skip) {
      summary.skipped++;
      continue;
    }
    summary.warnings.push(...mapped.warnings);
    summary[mapped.product.fulfillment]++;
    const [existing] = await db
      .select({ id: schema.products.id })
      .from(schema.products)
      .where(or(eq(schema.products.shopifyId, mapped.product.shopifyId), eq(schema.products.handle, mapped.product.handle)));
    const productId = existing?.id ?? crypto.randomUUID();
    const { visible: _keepVisibility, ...rest } = mapped.product; // eslint-disable-line @typescript-eslint/no-unused-vars
    // One atomic D1 batch per product. Re-imports never change whether a product is shown.
    await db.batch([
      existing
        ? db.update(schema.products).set({ ...rest, updatedAt: new Date() }).where(eq(schema.products.id, productId))
        : db.insert(schema.products).values({ ...mapped.product, id: productId }),
      ...mapped.variants.map((v) =>
        db
          .insert(schema.variants)
          .values({ ...v, productId })
          .onConflictDoUpdate({ target: schema.variants.shopifyVariantId, set: { ...v, productId } }),
      ),
    ]);
    summary[existing ? "updated" : "created"]++;
  }
  return summary;
}
