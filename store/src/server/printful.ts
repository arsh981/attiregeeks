import "server-only";
import type { Address, PrintfulFile, PrintfulOption } from "@/db/schema";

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

export async function printful<T>(
  path: string,
  init: { method?: string; body?: unknown; storeId?: string | null } = {},
): Promise<T> {
  const token = process.env.PRINTFUL_API_TOKEN;
  if (!token) throw new PrintfulError("Printful isn't set up yet (PRINTFUL_API_TOKEN)", 0);
  const storeId = init.storeId === undefined ? process.env.PRINTFUL_STORE_ID : init.storeId;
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
};

/**
 * File types the Shopify-linked store uses that Printful's orders API refuses. The DTF inside label
 * ("label_inside_dtf") was made in Printful's label designer: the API calls the file a temporary preview
 * and the type unsupported, so orders skip it (the shirt still prints, just without the custom neck label).
 */
const UNORDERABLE_FILE_TYPES = new Set(["preview", "label_inside_dtf"]);

/** The print files to send with an order. */
export function orderableFiles(files: PrintfulFile[]) {
  return files.filter((f) => !UNORDERABLE_FILE_TYPES.has(f.type ?? ""));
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
      files: orderableFiles(i.files).map((f) => (f.id ? { id: f.id, ...(f.type ? { type: f.type } : {}) } : { url: f.url, ...(f.type ? { type: f.type } : {}) })),
      ...(i.options.length ? { options: i.options } : {}),
    })),
    retail_costs: {
      currency: input.currency.toUpperCase(),
      shipping: ((input.shippingCents ?? 0) / 100).toFixed(2),
    },
  };
}

/** Create the order and (unless PRINTFUL_CONFIRM_ORDERS=0) submit it for fulfilment straight away. */
export async function createPrintfulOrder(body: ReturnType<typeof buildPrintfulOrder>) {
  const confirm = process.env.PRINTFUL_CONFIRM_ORDERS !== "0";
  return printful<PrintfulOrder>(`/orders?confirm=${confirm ? "true" : "false"}`, { method: "POST", body });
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

/** Catalog info (type and description) for a blank product, e.g. "Unisex Hoodie". */
export async function getCatalogProduct(productId: number) {
  return printful<{ product: { id: number; type_name?: string; type?: string; description?: string } }>(`/products/${productId}`);
}

// ---- Webhooks ----

export const PRINTFUL_WEBHOOK_TYPES = ["package_shipped", "order_failed", "order_canceled", "order_put_hold", "order_remove_hold"];

export async function registerPrintfulWebhook(url: string) {
  return printful<unknown>("/webhooks", { method: "POST", body: { url, types: PRINTFUL_WEBHOOK_TYPES } });
}
