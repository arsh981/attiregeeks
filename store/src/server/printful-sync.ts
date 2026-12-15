import "server-only";
import { eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { slugify, toCents } from "@/lib/money";
import { storeCurrency } from "./config";
import { getCatalogProduct, getStoreProduct, listStoreProducts, type PrintfulStoreVariant } from "./printful";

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
    }

    let handle = existing?.handle;
    if (!handle) {
      const base = slugify(sp.name) || `product-${sp.id}`;
      handle = base;
      for (let n = 2; (await db.select({ id: schema.products.id }).from(schema.products).where(eq(schema.products.handle, handle))).length; n++) handle = `${base}-${n}`;
    }
    const productId = existing?.id ?? crypto.randomUUID();
    const fields = { title: sp.name, images, optionNames, updatedAt: new Date() };

    const known = existing
      ? await db.select({ id: schema.variants.id, sync: schema.variants.printfulSyncVariantId }).from(schema.variants).where(eq(schema.variants.productId, productId))
      : [];
    const bySync = new Map(known.map((k) => [k.sync, k.id]));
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
        imageUrl: preview(v),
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
