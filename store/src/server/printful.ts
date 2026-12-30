import "server-only";
import type { Address, PrintfulFile, PrintfulOption } from "@/db/schema";
import { sizeGuideHtml, type PrintfulSizeTable } from "@/lib/size-guide";
import { swatchFor } from "@/lib/storefront";

/**
 * Thin client for Printful's API (v1). Uses a private token. With an
 * account-level token, PRINTFUL_STORE_ID picks the store orders go to (the
 * "Manual order / API" store); a store-level token needs no store id.
 */
const BASE = "https://api.printful.com";

export class PrintfulError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

export function printfulEnabled() {
  return !!process.env.PRINTFUL_API_TOKEN;
}

/** Printful calls made by this Worker instance; the design bot reads it to stay under Printful's limit (120 a minute). */
export const printfulCalls = { count: 0 };

/** True for Printful's "too many requests" answer, whether it came as a 429 or inside a failed task. */
export function isRateLimited(e: unknown) {
  return (e instanceof PrintfulError && e.status === 429) || (e instanceof Error && /too many requests|rate limit/i.test(e.message));
}

export async function printful<T>(
  path: string,
  init: { method?: string; body?: unknown; storeId?: string | null } = {},
): Promise<T> {
  const token = process.env.PRINTFUL_API_TOKEN;
  if (!token) throw new PrintfulError("Printful isn't set up yet (PRINTFUL_API_TOKEN)", 0);
  const storeId = init.storeId === undefined ? process.env.PRINTFUL_STORE_ID : init.storeId;
  printfulCalls.count++;
  const res = await fetch(`${BASE}${path}`, {
    method: init.method ?? "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(storeId ? { "X-PF-Store-Id": storeId } : {}),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    cache: "no-store",
  });
  const json = (await res.json().catch(() => ({}))) as { result?: T; error?: { message?: string } | string };
  if (!res.ok) {
    const msg = typeof json.error === "string" ? json.error : json.error?.message;
    throw new PrintfulError(msg || `Printful returned ${res.status}`, res.status);
  }
  return json.result as T;
}

// ---- Shipping rates ----

export type PrintfulRate = {
  id: string; // STANDARD, EXPRESS, ...
  name: string;
  rate: string;
  currency: string;
  minDeliveryDays?: number;
  maxDeliveryDays?: number;
};

export async function shippingRates(input: {
  country: string;
  state?: string | null;
  items: { variantId: number; quantity: number }[];
  currency: string;
}) {
  return printful<PrintfulRate[]>("/shipping/rates", {
    method: "POST",
    body: {
      recipient: { country_code: input.country, ...(input.state ? { state_code: input.state } : {}) },
      items: input.items.map((i) => ({ variant_id: i.variantId, quantity: i.quantity })),
      currency: input.currency.toUpperCase(),
    },
  });
}

// ---- Orders ----

export type PrintfulShipment = {
  id: number;
  carrier?: string;
  service?: string;
  tracking_number?: string | number;
  tracking_url?: string;
  shipped_at?: number;
  ship_date?: string;
};

export type PrintfulOrder = {
  id: number;
  external_id: string | null;
  status: string; // draft, pending, failed, canceled, inprocess, onhold, partial, fulfilled
  shipments?: PrintfulShipment[];
};

export type PrintfulOrderItem = {
  variantId: number;
  quantity: number;
  files: PrintfulFile[];
  options: PrintfulOption[];
  name: string;
  retailPriceCents: number;
  externalId: string;
  /** The variant's colour, used to pick a white or black neck label. */
  garmentColour?: string | null;
};

/**
 * Neck labels. The Shopify-linked store's DTF inside labels ("label_inside_dtf") were made in Printful's
 * label designer, and the orders API refuses those files as temporary previews. Orders send one of the
 * owner's two logo files from the Printful File library instead: white on dark garments, black on light ones.
 * PRINTFUL_LABEL_WHITE_FILE_ID / PRINTFUL_LABEL_BLACK_FILE_ID override them; "off" leaves the label out.
 */
const LABEL_WHITE_FILE_ID = 659919572; // attire-white.png
const LABEL_BLACK_FILE_ID = 660254825; // ag-png.png

export function labelFileId(dark: boolean): number | null {
  const raw = (dark ? process.env.PRINTFUL_LABEL_WHITE_FILE_ID : process.env.PRINTFUL_LABEL_BLACK_FILE_ID)?.trim();
  if (raw === "off") return null;
  const n = raw ? Number(raw) : NaN;
  return Number.isInteger(n) && n > 0 ? n : dark ? LABEL_WHITE_FILE_ID : LABEL_BLACK_FILE_ID;
}

/** True when a garment colour is dark enough to need the white label. */
export function isDarkGarment(colour: string | null | undefined): boolean {
  if (!colour) return false;
  const hex = swatchFor(colour)?.match(/#([0-9a-f]{6})/i)?.[1];
  if (hex) {
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.5;
  }
  return /black|navy|charcoal|dark|forest|maroon|burgundy|chocolate|brown|purple|royal|military|olive|asphalt|graphite|heather|red|green/i.test(colour);
}

/**
 * How to send the neck label. "saved" keeps a "label_inside" file as it is (all-over-print garments take it),
 * "native" puts our logo on Printful's own label template instead, and "none" leaves the neck label out.
 */
export type LabelMode = "saved" | "native" | "none";

/** True when Printful refused a request because of the neck label, e.g. "Unsupported file type: label_inside". */
export function isLabelRefusal(e: unknown) {
  return e instanceof PrintfulError && e.status === 400 && /label|template_type/i.test(e.message);
}

/** Runs a Printful request, and if the neck label is refused tries the next way of sending it. The label must never block a product or an order. */
export async function withLabelFallback<T>(send: (label: LabelMode) => Promise<T>): Promise<{ result: T; label: LabelMode }> {
  for (const label of ["saved", "native"] as const) {
    try {
      return { result: await send(label), label };
    } catch (e) {
      if (!isLabelRefusal(e)) throw e;
      console.error(`Printful refused the ${label} neck label:`, (e as Error).message);
    }
  }
  return { result: await send("none"), label: "none" };
}

/** The print files to send with an order: no mockup previews, and the neck label swapped for a library logo. */
export function orderableFiles(files: PrintfulFile[], garmentColour?: string | null, label: LabelMode = "saved"): PrintfulFile[] {
  return files.flatMap((f): PrintfulFile[] => {
    if (f.type === "preview") return [];
    const isLabel = f.type === "label_inside_dtf" || f.type === "label_inside";
    if (isLabel && label === "none") return [];
    if (f.type === "label_inside_dtf" || (isLabel && label === "native")) {
      const id = labelFileId(isDarkGarment(garmentColour));
      // Printful only takes a logo file here on its "native" label template (a "custom" label is refused).
      return id ? [{ type: f.type, id, options: [{ id: "template_type", value: "native" }] }] : [];
    }
    return [f];
  });
}

/** The body for POST /orders. Pure so it can be tested. */
export function buildPrintfulOrder(input: {
  externalId: string;
  shippingMethod?: string | null;
  address: Address;
  email?: string | null;
  currency: string;
  items: PrintfulOrderItem[];
  shippingCents?: number;
  discountCents?: number;
  packingSlip?: { message: string; logo_url: string; store_name: string; email: string; custom_order_id: string };
  label?: LabelMode;
}) {
  const a = input.address;
  return {
    external_id: input.externalId,
    shipping: input.shippingMethod || "STANDARD",
    recipient: {
      name: a.name,
      address1: a.line1,
      address2: a.line2 || undefined,
      city: a.city,
      state_code: a.state || undefined,
      country_code: a.country,
      zip: a.postalCode,
      phone: a.phone || undefined,
      email: input.email || undefined,
    },
    items: input.items.map((i) => ({
      external_id: i.externalId,
      variant_id: i.variantId,
      quantity: i.quantity,
      name: i.name,
      retail_price: (i.retailPriceCents / 100).toFixed(2),
      files: orderableFiles(i.files, i.garmentColour, input.label).map((f) => ({
        ...(f.id ? { id: f.id } : { url: f.url }),
        ...(f.type ? { type: f.type } : {}),
        ...(f.options?.length ? { options: f.options } : {}),
      })),
      ...(i.options.length ? { options: i.options } : {}),
    })),
    retail_costs: {
      currency: input.currency.toUpperCase(),
      ...(input.discountCents ? { discount: (input.discountCents / 100).toFixed(2) } : {}),
      shipping: ((input.shippingCents ?? 0) / 100).toFixed(2),
    },
    ...(input.packingSlip ? { packing_slip: input.packingSlip } : {}),
  };
}

/** Create the order and (unless PRINTFUL_CONFIRM_ORDERS=0) submit it for fulfilment straight away. */
export async function createPrintfulOrder(body: ReturnType<typeof buildPrintfulOrder>) {
  const confirm = process.env.PRINTFUL_CONFIRM_ORDERS !== "0";
  const create = (b: object) => printful<PrintfulOrder>(`/orders?confirm=${confirm ? "true" : "false"}`, { method: "POST", body: b });
  try {
    return await create(body);
  } catch (e) {
    // A 400 means no order was made. The branded packing slip is only a nicety, so it must never hold an order up.
    if (!body.packing_slip || !(e instanceof PrintfulError) || e.status !== 400 || isLabelRefusal(e)) throw e;
    const order = await create({ ...body, packing_slip: undefined });
    console.error("Printful refused the branded packing slip, sent the order without it:", e.message);
    return order;
  }
}

/** Look up an order by our external id. Returns null if Printful doesn't have it. */
export async function getPrintfulOrder(externalId: string) {
  try {
    return await printful<PrintfulOrder>(`/orders/@${encodeURIComponent(externalId)}`);
  } catch (e) {
    if (e instanceof PrintfulError && e.status === 404) return null;
    throw e;
  }
}

// ---- Products in the old Shopify-linked store (for the one-time import) ----

export type PrintfulSyncVariant = {
  id: number;
  external_id: string | null; // Shopify variant id
  variant_id: number; // Printful catalog variant
  retail_price: string;
  sku: string | null;
  files: { id: number; type: string; url: string | null; preview_url: string | null; thumbnail_url?: string | null }[];
  options: PrintfulOption[];
  product?: { image?: string; name?: string };
};

export type PrintfulSyncProduct = { id: number; external_id: string | null; name: string; thumbnail_url?: string | null };

/** List products of an ecommerce-platform store (e.g. Shopify) via the Ecommerce Platform Sync API. */
export async function listSyncProducts(storeId: string | null) {
  const all: PrintfulSyncProduct[] = [];
  for (let offset = 0; offset < 5000; offset += 100) {
    const page = await printful<PrintfulSyncProduct[]>(`/sync/products?limit=100&offset=${offset}`, { storeId });
    all.push(...page);
    if (page.length < 100) break;
  }
  return all;
}

export async function getSyncProduct(storeId: string | null, id: number) {
  return printful<{ sync_product: PrintfulSyncProduct; sync_variants: PrintfulSyncVariant[] }>(`/sync/products/${id}`, {
    storeId,
  });
}

// ---- Products in the Manual order / API store (new products after Shopify) ----

export type PrintfulStoreVariant = PrintfulSyncVariant & {
  name: string; // e.g. "Faith Hoodie - Black / M"
  currency?: string;
  color?: string | null;
  size?: string | null;
  availability_status?: string;
  is_ignored?: boolean;
  product: { variant_id: number; product_id: number; image?: string; name?: string };
};

/** Products made in the Manual order / API store (PRINTFUL_STORE_ID), via the Products API. */
export async function listStoreProducts() {
  const all: PrintfulSyncProduct[] = [];
  for (let offset = 0; offset < 5000; offset += 100) {
    const page = await printful<PrintfulSyncProduct[]>(`/store/products?limit=100&offset=${offset}`);
    all.push(...page);
    if (page.length < 100) break;
  }
  return all;
}

export async function getStoreProduct(id: number) {
  return printful<{ sync_product: PrintfulSyncProduct; sync_variants: PrintfulStoreVariant[] }>(`/store/products/${id}`);
}

export type PrintfulNewSyncProduct = {
  sync_product: { external_id: string; name: string; thumbnail?: string };
  sync_variants: { external_id: string; variant_id: number; retail_price: string; files: unknown[]; options?: PrintfulOption[] }[];
};

/** Create a product in the Manual order / API store (PRINTFUL_STORE_ID). */
export async function createStoreProduct(body: PrintfulNewSyncProduct) {
  return printful<{ id: number; external_id: string; name: string }>("/store/products", { method: "POST", body });
}

/** Delete a product from the Manual order / API store. Fine if it's already gone. */
export async function deleteStoreProduct(id: string) {
  await printful(`/store/products/${id}`, { method: "DELETE" }).catch((e) => {
    if (!(e instanceof PrintfulError && (e.status === 404 || /not found/i.test(e.message)))) throw e;
  });
}

/** Catalog info (type and description) for a blank product, e.g. "Unisex Hoodie". */
export async function getCatalogProduct(productId: number) {
  return printful<{ product: { id: number; type_name?: string; type?: string; description?: string } }>(`/products/${productId}`);
}

/** A blank's size tables as the HTML that ends a description, or "" if Printful has none. */
export async function getSizeGuideHtml(productId: number) {
  const sizes = await printful<{ size_tables?: PrintfulSizeTable[] }>(`/products/${productId}/sizes?unit=inches,cm`).catch(() => null);
  return sizeGuideHtml(sizes?.size_tables ?? []);
}

// ---- Webhooks ----

export const PRINTFUL_WEBHOOK_TYPES = ["package_shipped", "order_failed", "order_canceled", "order_put_hold", "order_remove_hold"];

export async function registerPrintfulWebhook(url: string) {
  return printful<unknown>("/webhooks", { method: "POST", body: { url, types: PRINTFUL_WEBHOOK_TYPES } });
}
