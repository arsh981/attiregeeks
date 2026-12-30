import "server-only";
import { and, asc, eq, inArray, isNotNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { slugify, toCents } from "@/lib/money";
import { storeCurrency } from "./config";
import { absoluteUrl } from "@/lib/storefront";
import { createStoreProduct, getCatalogProduct, getSizeGuideHtml, getStoreProduct, listStoreProducts, orderableFiles, withLabelFallback, type PrintfulStoreVariant } from "./printful";

/** Colour and size of a Printful variant, from its fields or its name ("Faith Hoodie - Black / M"). */
export function variantOptions(v: Pick<PrintfulStoreVariant, "name" | "color" | "size">, productName: string) {
  if (v.color || v.size) return { color: v.color || null, size: v.size || null };
  let rest = v.name.startsWith(productName) ? v.name.slice(productName.length) : v.name.slice(v.name.lastIndexOf(" - ") + 1);
  rest = rest.replace(/^\s*-\s*/, "").trim();
  const parts = rest.split(" / ").map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2) return { color: parts[0], size: parts[parts.length - 1] };
  return { color: null, size: parts[0] ?? null };
}

/** Pick a category for a new product: reuse an existing one that fits (e.g. "Hoodies"), else Printful's type. */
export function pickProductType(catalogType: string, existing: string[]) {
  const words: [RegExp, RegExp][] = [
    [/crop/i, /crop/i],
    [/hoodie/i, /hoodie/i],
    [/sweatshirt/i, /sweatshirt/i],
    [/polo/i, /polo/i],
    [/button|shirt.*long sleeve/i, /button/i],
    [/t-?shirt|tee/i, /t-?shirt|tee/i],
    [/hat|cap|beanie/i, /hat|cap|beanie|accessor/i],
  ];
  for (const [want, match] of words) {
    if (!want.test(catalogType)) continue;
    const found = existing.find((t) => match.test(t));
    if (found) return found;
  }
  return catalogType;
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

/**
 * Brings products made in Printful's Manual order / API store into the shop.
 * New products are added and shown; existing ones get new sizes, colours,
 * prices and mockups but keep the category, brand and show/hide set in /admin.
 */
export async function syncFromPrintful() {
  const summary = { created: 0, updated: 0, warnings: [] as string[] };
  const currency = storeCurrency().toUpperCase();
  const types = (await db.selectDistinct({ t: schema.products.productType }).from(schema.products)).map((r) => r.t).filter(Boolean);

  for (const [index, listed] of (await listStoreProducts()).entries()) {
    const { sync_product: sp, sync_variants } = await getStoreProduct(listed.id);
    const variants = sync_variants.filter((v) => !v.is_ignored);
    if (!variants.length) continue;
    if (variants.some((v) => v.currency && v.currency.toUpperCase() !== currency))
      summary.warnings.push(`${sp.name}: prices in Printful are not in ${currency}; check them`);

    const opts = variants.map((v) => variantOptions(v, sp.name));
    const optionNames = [...(opts.some((o) => o.color) ? ["Color"] : []), ...(opts.some((o) => o.size) ? ["Size"] : [])];
    const preview = (v: PrintfulStoreVariant) => v.files.find((f) => f.type === "preview")?.preview_url ?? v.product.image ?? null;
    const images = [...new Set([sp.thumbnail_url, ...variants.map(preview)].filter((u): u is string => !!u))];

    const [existing] = await db
      .select()
      .from(schema.products)
      .where(eq(schema.products.printfulSyncProductId, String(sp.id)));

    let productType = existing?.productType ?? "";
    let descriptionHtml = existing?.descriptionHtml ?? "";
    if (!existing) {
      const catalog = await getCatalogProduct(variants[0].product.product_id).catch(() => null);
      productType = pickProductType(catalog?.product.type_name ?? catalog?.product.type ?? "", types);
      if (productType && !types.includes(productType)) types.push(productType);
      descriptionHtml = (catalog?.product.description ?? "")
        .split(/\n\s*\n/)
        .map((p) => p.trim())
        .filter(Boolean)
        .map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`)
        .join("");
      descriptionHtml += await getSizeGuideHtml(variants[0].product.product_id);
    }

    let handle = existing?.handle;
    if (!handle) {
      const base = slugify(sp.name) || `product-${sp.id}`;
      handle = base;
      for (let n = 2; (await db.select({ id: schema.products.id }).from(schema.products).where(eq(schema.products.handle, handle))).length; n++) handle = `${base}-${n}`;
    }
    const productId = existing?.id ?? crypto.randomUUID();
    // Products already in the shop keep their own photos (Printful mockups are only used for new ones).
    const fields = { title: sp.name, images: existing?.images.length ? existing.images : images, optionNames, updatedAt: new Date() };

    const known = existing
      ? await db
          .select({ id: schema.variants.id, sync: schema.variants.printfulSyncVariantId, imageUrl: schema.variants.imageUrl })
          .from(schema.variants)
          .where(eq(schema.variants.productId, productId))
      : [];
    const bySync = new Map(known.map((k) => [k.sync, k.id]));
    const imageBySync = new Map(known.map((k) => [k.sync, k.imageUrl]));
    const seen = new Set<string>();

    const rows = variants.map((v, i) => {
      const o = opts[i];
      const options = [...(optionNames.includes("Color") ? [o.color ?? ""] : []), ...(optionNames.includes("Size") ? [o.size ?? ""] : [])];
      const syncId = String(v.id);
      seen.add(syncId);
      return {
        id: bySync.get(syncId) ?? crypto.randomUUID(),
        productId,
        title: options.join(" / ") || "Default Title",
        options,
        priceCents: toCents(v.retail_price) ?? 0,
        sku: v.sku || null,
        imageUrl: imageBySync.get(syncId) || preview(v),
        available: !v.availability_status || v.availability_status === "active",
        position: i + 1,
        printfulVariantId: v.variant_id,
        printfulSyncVariantId: syncId,
        printfulFiles: v.files.filter((f) => f.type !== "preview").map((f) => (f.url ? { type: f.type, url: f.url } : { type: f.type, id: f.id })),
        printfulOptions: v.options ?? [],
      };
    });
    const gone = known.filter((k) => k.sync && !seen.has(k.sync)).map((k) => k.id);

    await db.batch([
      existing
        ? db.update(schema.products).set(fields).where(eq(schema.products.id, productId))
        : db.insert(schema.products).values({
            ...fields,
            id: productId,
            handle,
            descriptionHtml,
            productType,
            brand: "attire",
            fulfillment: "printful",
            visible: true,
            sortOrder: 1000 + index,
            printfulSyncProductId: String(sp.id),
          }),
      ...rows.map((r) => db.insert(schema.variants).values(r).onConflictDoUpdate({ target: schema.variants.id, set: r })),
      ...(gone.length ? [db.update(schema.variants).set({ available: false }).where(inArray(schema.variants.id, gone))] : []),
    ]);
    summary[existing ? "updated" : "created"]++;
  }
  return summary;
}

/**
 * Copies shop products into the Manual order / API store so they can be seen and edited in Printful.
 * Each run copies up to `limit` products that aren't there yet and links them, so a later
 * "Sync from Printful" updates them in place instead of adding duplicates.
 */
export async function copyToPrintful(limit = 15, origin = process.env.APP_URL || "https://attiregeeks.com") {
  const summary = { copied: 0, left: 0, failed: [] as string[], noLabel: [] as string[] };
  const inStore = new Set((await listStoreProducts()).map((p) => String(p.id)));
  const products = (
    await db
      .select()
      .from(schema.products)
      .where(eq(schema.products.fulfillment, "printful"))
      .orderBy(asc(schema.products.sortOrder), asc(schema.products.title))
  ).filter((p) => !p.printfulSyncProductId || !inStore.has(p.printfulSyncProductId));

  for (const p of products) {
    if (summary.copied + summary.failed.length >= limit) {
      summary.left++;
      continue;
    }
    const variants = (
      await db
        .select()
        .from(schema.variants)
        .where(and(eq(schema.variants.productId, p.id), isNotNull(schema.variants.printfulVariantId)))
        .orderBy(asc(schema.variants.position))
    ).filter((v) => v.available && v.printfulFiles.length);
    if (!variants.length) continue;
    const colourAt = p.optionNames.indexOf("Color");
    try {
      const { result: created, label } = await withLabelFallback((mode) => createStoreProduct({
        sync_product: { external_id: p.id, name: p.title, ...(p.images[0] ? { thumbnail: absoluteUrl(p.images[0], origin) } : {}) },
        sync_variants: variants.map((v) => ({
          external_id: v.id,
          variant_id: v.printfulVariantId!,
          retail_price: (v.priceCents / 100).toFixed(2),
          files: orderableFiles(v.printfulFiles, colourAt >= 0 ? v.options[colourAt] : null, mode).map((f) => ({
            ...(f.id ? { id: f.id } : { url: f.url }),
            ...(f.type ? { type: f.type } : {}),
            ...(f.options?.length ? { options: f.options } : {}),
          })),
          ...(v.printfulOptions.length ? { options: v.printfulOptions } : {}),
        })),
      }));
      const { sync_variants } = await getStoreProduct(created.id);
      await db.batch([
        db.update(schema.products).set({ printfulSyncProductId: String(created.id) }).where(eq(schema.products.id, p.id)),
        ...sync_variants
          .filter((sv) => sv.external_id)
          .map((sv) => db.update(schema.variants).set({ printfulSyncVariantId: String(sv.id) }).where(eq(schema.variants.id, sv.external_id!))),
      ]);
      summary.copied++;
      if (label === "none") summary.noLabel.push(p.title);
    } catch (e) {
      summary.failed.push(`${p.title}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return summary;
}
