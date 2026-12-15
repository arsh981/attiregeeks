import { toCents } from "@/lib/money";
import type { PrintfulFile, PrintfulOption } from "@/db/schema";

/** The parts of Shopify's public /products.json we use. */
export type ShopifyProduct = {
  id: number;
  title: string;
  handle: string;
  body_html: string | null;
  product_type: string;
  tags: string[] | string;
  options: { name: string; position: number }[];
  images: { id: number; src: string; variant_ids: number[] }[];
  variants: {
    id: number;
    title: string;
    option1: string | null;
    option2: string | null;
    option3: string | null;
    sku: string | null;
    price: string;
    compare_at_price: string | null;
    available?: boolean;
    position: number;
    featured_image?: { src: string } | null;
  }[];
};

/** What we need from a Printful sync variant, keyed by its Shopify variant id. */
export type PrintfulMatch = {
  syncProductId: number;
  syncVariantId: number;
  variantId: number;
  files: { id: number; type: string; url: string | null; preview_url: string | null }[];
  options: PrintfulOption[];
};

export type MappedProduct = {
  skip: boolean;
  product: {
    handle: string;
    title: string;
    descriptionHtml: string;
    brand: "attire" | "wellness";
    fulfillment: "printful" | "manual";
    productType: string;
    tags: string[];
    images: string[];
    optionNames: string[];
    visible: boolean;
    sortOrder: number;
    shopifyId: string;
    printfulSyncProductId: string | null;
  };
  variants: {
    title: string;
    options: string[];
    priceCents: number;
    compareAtCents: number | null;
    sku: string | null;
    imageUrl: string | null;
    available: boolean;
    position: number;
    shopifyVariantId: string;
    printfulVariantId: number | null;
    printfulSyncVariantId: string | null;
    printfulFiles: PrintfulFile[];
    printfulOptions: PrintfulOption[];
  }[];
  warnings: string[];
};

const WELLNESS = /shilajit|wellness|resin/i;
const SIGNAGE = /signage/i;

/**
 * Turn one Shopify product (plus any Printful sync variants linked to it) into
 * our product and variants. Printful products are AttireGeeks apparel;
 * shilajit is WellnessGeeks and shipped by hand; SignageGeeks plans are skipped
 * (they move to Stripe in the signage app).
 */
/** Shopify left product_type empty for most products; guess a category from the title so menus and collections work. */
export function inferProductType(title: string, productType: string | null | undefined) {
  if (productType?.trim()) return productType.trim();
  const rules: [RegExp, string][] = [
    [/shilajit|resin/i, "Wellness"],
    [/crop/i, "Cropped Hoodies"],
    [/hoodie/i, "Hoodies"],
    [/sweatshirt|crewneck/i, "Sweatshirts"],
    [/polo/i, "Polo T-Shirts"],
    [/button/i, "Button-Up Shirts"],
    [/t-?shirt|\btee\b/i, "T-Shirts"],
    [/fanny|bag|hat|cap|beanie|mug|sticker/i, "Accessories"],
  ];
  return rules.find(([re]) => re.test(title))?.[1] ?? "";
}

export function mapShopifyProduct(sp: ShopifyProduct, printful: Map<string, PrintfulMatch>, sortOrder = 0): MappedProduct {
  const tags = Array.isArray(sp.tags) ? sp.tags : sp.tags.split(",").map((t) => t.trim()).filter(Boolean);
  const haystack = `${sp.title} ${sp.product_type} ${tags.join(" ")}`;
  const matches = sp.variants.map((v) => printful.get(String(v.id)) ?? null);
  const isPrintful = matches.some(Boolean);
  // Printful lists every Shopify product (even ignored ones), so shilajit can look "in Printful": the title decides.
  const isWellness = /shilajit/i.test(sp.title) || (!isPrintful && WELLNESS.test(haystack));
  const warnings: string[] = [];
  if (isPrintful && matches.some((m) => !m)) warnings.push(`${sp.title}: some sizes/colours aren't in Printful and are hidden`);
  if (!isPrintful && !isWellness && !SIGNAGE.test(haystack)) warnings.push(`${sp.title}: not in Printful, imported hidden as a hand-shipped product`);

  const imageFor = (variantId: number, fallback?: string | null) =>
    sp.images.find((i) => i.variant_ids.includes(variantId))?.src ?? fallback ?? null;

  return {
    skip: SIGNAGE.test(haystack),
    warnings,
    product: {
      handle: sp.handle,
      title: sp.title,
      descriptionHtml: sp.body_html ?? "",
      brand: isWellness ? "wellness" : "attire",
      fulfillment: isPrintful && !isWellness ? "printful" : "manual",
      productType: inferProductType(sp.title, sp.product_type),
      tags,
      images: sp.images.map((i) => i.src),
      optionNames: sp.options.filter((o) => o.name !== "Title").map((o) => o.name),
      visible: isPrintful || isWellness,
      sortOrder,
      shopifyId: String(sp.id),
      printfulSyncProductId: matches.find(Boolean) ? String(matches.find(Boolean)!.syncProductId) : null,
    },
    variants: sp.variants.map((v, i) => {
      const m = matches[i];
      const preview = m?.files.find((f) => f.type === "preview")?.preview_url ?? null;
      return {
        title: v.title,
        options: [v.option1, v.option2, v.option3].filter((o): o is string => !!o && o !== "Default Title"),
        priceCents: toCents(v.price) ?? 0,
        compareAtCents: toCents(v.compare_at_price),
        sku: v.sku || null,
        imageUrl: v.featured_image?.src ?? imageFor(v.id, preview),
        available: (v.available ?? true) && (!isPrintful || !!m),
        position: v.position ?? i + 1,
        shopifyVariantId: String(v.id),
        printfulVariantId: m?.variantId ?? null,
        printfulSyncVariantId: m ? String(m.syncVariantId) : null,
        // Print files only (the "preview" file is the mockup photo). URLs keep working outside the old store.
        printfulFiles: (m?.files ?? [])
          .filter((f) => f.type !== "preview")
          .map((f) => (f.url ? { type: f.type, url: f.url } : { type: f.type, id: f.id })),
        printfulOptions: m?.options ?? [],
      };
    }),
  };
}
