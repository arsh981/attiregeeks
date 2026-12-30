import { sqliteTable, text, integer, uniqueIndex, index } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

// Cloudflare D1 (SQLite). Booleans and timestamps are stored as integers,
// lists and objects as JSON text; Drizzle converts them both ways.
const id = () => text("id").primaryKey().$defaultFn(() => crypto.randomUUID());
const ts = (name: string) => integer(name, { mode: "timestamp_ms" });
const stamp = (name: string) => ts(name).notNull().default(sql`(unixepoch() * 1000)`);
const createdAt = () => stamp("created_at");
const bool = (name: string) => integer(name, { mode: "boolean" });

/** Which site a product belongs to. "wellness" moves to wellness.attiregeeks.com later. */
export const BRAND_VALUES = ["attire", "wellness"] as const;
/** Who ships it: Printful (automatic) or the AttireGeeks team (by hand). */
export const FULFILLMENT_KINDS = ["printful", "manual"] as const;
export const PAYMENT_STATUSES = ["pending", "paid", "expired", "refunded"] as const;
export const FULFILLMENT_STATUSES = [
  "pending", // waiting to be sent to Printful, or waiting for the team to ship
  "submitted", // accepted by Printful, being made
  "on_hold", // Printful needs attention (address, billing, file problem)
  "failed", // couldn't be sent to Printful; retry from admin
  "shipped",
  "canceled",
] as const;

export type PrintfulFile = { type?: string; url?: string; id?: number; options?: PrintfulOption[] };
export type PrintfulOption = { id: string; value: unknown };

export const products = sqliteTable(
  "products",
  {
    id: id(),
    handle: text("handle").notNull().unique(), // URL: /products/<handle>, same as on Shopify
    title: text("title").notNull(),
    descriptionHtml: text("description_html").notNull().default(""),
    brand: text("brand", { enum: BRAND_VALUES }).notNull().default("attire"),
    fulfillment: text("fulfillment", { enum: FULFILLMENT_KINDS }).notNull().default("printful"),
    productType: text("product_type").notNull().default(""),
    tags: text("tags", { mode: "json" }).$type<string[]>().notNull().default([]),
    images: text("images", { mode: "json" }).$type<string[]>().notNull().default([]),
    optionNames: text("option_names", { mode: "json" }).$type<string[]>().notNull().default([]),
    visible: bool("visible").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    shopifyId: text("shopify_id").unique(),
    printfulSyncProductId: text("printful_sync_product_id"),
    createdAt: createdAt(),
    updatedAt: stamp("updated_at"),
  },
  (t) => [index("products_brand").on(t.brand, t.visible)],
);

export const variants = sqliteTable(
  "variants",
  {
    id: id(),
    productId: text("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
    title: text("title").notNull(), // e.g. "Black / M"
    options: text("options", { mode: "json" }).$type<string[]>().notNull().default([]), // in the product's optionNames order
    priceCents: integer("price_cents").notNull(),
    compareAtCents: integer("compare_at_cents"),
    sku: text("sku"),
    imageUrl: text("image_url"),
    available: bool("available").notNull().default(true),
    position: integer("position").notNull().default(0),
    shopifyVariantId: text("shopify_variant_id").unique(),
    // Printful: catalog variant + print files, so orders work from any Printful store
    printfulVariantId: integer("printful_variant_id"),
    printfulSyncVariantId: text("printful_sync_variant_id"),
    printfulFiles: text("printful_files", { mode: "json" }).$type<PrintfulFile[]>().notNull().default([]),
    printfulOptions: text("printful_options", { mode: "json" }).$type<PrintfulOption[]>().notNull().default([]),
  },
  (t) => [index("variants_product").on(t.productId)],
);

export type Address = {
  name: string;
  line1: string;
  line2?: string | null;
  city: string;
  state?: string | null;
  postalCode: string;
  country: string;
  phone?: string | null;
};

/** The order number (#1001, …) is the key. */
export const orders = sqliteTable(
  "orders",
  {
    number: integer("number").primaryKey({ autoIncrement: true }),
    token: text("token").notNull().unique(), // secret for the customer's order page
    brand: text("brand", { enum: BRAND_VALUES }).notNull().default("attire"),
    email: text("email"),
    shippingAddress: text("shipping_address", { mode: "json" }).$type<Address>(),
    shippingCountry: text("shipping_country").notNull(),
    shippingState: text("shipping_state"),
    currency: text("currency").notNull(),
    subtotalCents: integer("subtotal_cents").notNull(),
    shippingCents: integer("shipping_cents").notNull().default(0),
    manualShippingCents: integer("manual_shipping_cents").notNull().default(0), // part of shipping for hand-shipped items
    // The shopper's discount code: item prices and the subtotal are before it, the total is after it
    discountCode: text("discount_code"),
    discountPercent: integer("discount_percent").notNull().default(0),
    discountCents: integer("discount_cents").notNull().default(0),
    totalCents: integer("total_cents").notNull(),
    // What the customer actually paid if Stripe converted to their currency
    paidAmount: integer("paid_amount"),
    paidCurrency: text("paid_currency"),
    shippingMethod: text("shipping_method"), // Printful method id, e.g. STANDARD
    paymentStatus: text("payment_status", { enum: PAYMENT_STATUSES }).notNull().default("pending"),
    customerId: text("customer_id"), // set when a signed-in customer checks out
    stripeSessionId: text("stripe_session_id"),
    stripePaymentIntentId: text("stripe_payment_intent_id"),
    createdAt: createdAt(),
    paidAt: ts("paid_at"),
    reminderSentAt: ts("reminder_sent_at"), // "you left something at checkout" email, sent once
  },
  (t) => [
    index("orders_created").on(t.createdAt),
    index("orders_payment_intent").on(t.stripePaymentIntentId),
    index("orders_customer").on(t.customerId),
    index("orders_email").on(t.email),
    index("orders_discount_code").on(t.discountCode),
  ],
);

export const orderItems = sqliteTable(
  "order_items",
  {
    id: id(),
    orderNumber: integer("order_number").notNull().references(() => orders.number, { onDelete: "cascade" }),
    variantId: text("variant_id").references(() => variants.id, { onDelete: "set null" }),
    fulfillment: text("fulfillment", { enum: FULFILLMENT_KINDS }).notNull(),
    productTitle: text("product_title").notNull(),
    variantTitle: text("variant_title").notNull(),
    imageUrl: text("image_url"),
    quantity: integer("quantity").notNull(),
    unitPriceCents: integer("unit_price_cents").notNull(),
  },
  (t) => [index("order_items_order").on(t.orderNumber)],
);

/** One per order per kind: the Printful part and the hand-shipped part are tracked separately. */
export const fulfillments = sqliteTable(
  "fulfillments",
  {
    id: id(),
    orderNumber: integer("order_number").notNull().references(() => orders.number, { onDelete: "cascade" }),
    kind: text("kind", { enum: FULFILLMENT_KINDS }).notNull(),
    status: text("status", { enum: FULFILLMENT_STATUSES }).notNull().default("pending"),
    printfulOrderId: text("printful_order_id"),
    printfulStatus: text("printful_status"),
    error: text("error"),
    carrier: text("carrier"),
    trackingNumber: text("tracking_number"),
    trackingUrl: text("tracking_url"),
    shippedAt: ts("shipped_at"),
    customerNotifiedAt: ts("customer_notified_at"),
    createdAt: createdAt(),
    updatedAt: stamp("updated_at"),
  },
  (t) => [uniqueIndex("fulfillments_order_kind").on(t.orderNumber, t.kind), index("fulfillments_status").on(t.kind, t.status)],
);

/** Product reviews: imported from Judge.me's CSV export, or written by customers from their order page. */
export const reviews = sqliteTable(
  "reviews",
  {
    id: id(),
    productHandle: text("product_handle").notNull(),
    rating: integer("rating").notNull(),
    title: text("title"),
    body: text("body").notNull().default(""),
    reviewerName: text("reviewer_name").notNull().default("Customer"),
    reviewedAt: ts("reviewed_at"),
    source: text("source").notNull().default("judgeme"), // "judgeme" or "customer"
    sourceKey: text("source_key").notNull().unique(), // de-dupes re-imports; "order:<number>:<handle>" for customer reviews
    published: bool("published").notNull().default(true),
    // Customer reviews: the order they came from (so only buyers can review) and the buyer's email
    orderNumber: integer("order_number"),
    email: text("email"),
    verified: bool("verified").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("reviews_handle").on(t.productHandle), index("reviews_pending").on(t.published, t.createdAt)],
);

/** Email sign-ups from the "Subscribe" box. Copied to Resend contacts when RESEND_API_KEY is set. */
export const subscribers = sqliteTable(
  "subscribers",
  {
    email: text("email").primaryKey(),
    brand: text("brand", { enum: BRAND_VALUES }).notNull().default("attire"),
    source: text("source").notNull().default("footer"),
    createdAt: createdAt(),
    resendSyncedAt: ts("resend_synced_at"),
  },
  (t) => [index("subscribers_created").on(t.createdAt)],
);

/**
 * Discount codes. With an email: a new visitor's personal code, good for one first order (server/discounts.ts).
 * Without: the owner's own, made in /admin/discounts. A paid order that carries the code counts as a use.
 */
export const discountCodes = sqliteTable(
  "discount_codes",
  {
    code: text("code").primaryKey(), // upper case
    email: text("email"), // lower case
    percent: integer("percent").notNull(),
    active: bool("active").notNull().default(true),
    minCents: integer("min_cents").notNull().default(0), // smallest subtotal it works on
    maxUses: integer("max_uses"), // null = no limit
    endsAt: ts("ends_at"),
    emailedAt: ts("emailed_at"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("discount_codes_email").on(t.email), index("discount_codes_emailed").on(t.emailedAt)],
);

/** Simple content pages (About, FAQ, policies). Body is plain text; blank lines start new paragraphs. */
export const pages = sqliteTable("pages", {
  slug: text("slug").primaryKey(),
  title: text("title").notNull(),
  body: text("body").notNull().default(""),
  inFooter: bool("in_footer").notNull().default(true),
  updatedAt: stamp("updated_at"),
});

/**
 * What the owner assistants have already said, so each alert goes out once
 * (key like "late:<fulfillment id>"). Also remembers when the owner last
 * messaged the WhatsApp number ("whatsapp:last_inbound"), which decides if
 * a free WhatsApp message can be sent.
 */
export const notices = sqliteTable("notices", {
  key: text("key").primaryKey(),
  at: stamp("at"),
});

/** Cloudflare Workers AI use per UTC day, so we stay inside the free daily allowance. */
export const aiUsage = sqliteTable("ai_usage", {
  day: text("day").primaryKey(), // YYYY-MM-DD (UTC, when Cloudflare's allowance resets)
  neurons: integer("neurons").notNull().default(0),
});
/**
 * Customer accounts. Sign in with a password (PBKDF2-hashed) and/or Google.
 * Past orders are shown for orders placed while signed in, plus any order with
 * the same email once that email is verified (Google emails count as verified).
 */
export const customers = sqliteTable("customers", {
  id: id(),
  email: text("email").notNull().unique(), // always lower case
  name: text("name"),
  passwordHash: text("password_hash"),
  googleSub: text("google_sub").unique(),
  emailVerifiedAt: ts("email_verified_at"),
  stripeCustomerId: text("stripe_customer_id"), // lets Stripe Checkout remember their address
  failedLogins: integer("failed_logins").notNull().default(0),
  lockedUntil: ts("locked_until"),
  /** Said yes to offers and reminder emails (an unticked box at sign-up, or the account page). */
  marketingOptIn: bool("marketing_opt_in").notNull().default(false),
  /** The browser cart, saved while signed in so a reminder can list it and another device can pick it up. */
  cart: text("cart", { mode: "json" }).$type<SavedCartItem[]>(),
  cartUpdatedAt: ts("cart_updated_at"),
  cartRemindedAt: ts("cart_reminded_at"),
  browseRemindedAt: ts("browse_reminded_at"),
  createdAt: createdAt(),
});

export type SavedCartItem = {
  variantId: string;
  quantity: number;
  title: string;
  variantTitle: string;
  priceCents: number;
  imageUrl: string | null;
  handle: string;
};

/** Products a signed-in customer looked at, for the "still thinking it over?" reminder. */
export const productViews = sqliteTable(
  "product_views",
  {
    customerId: text("customer_id").notNull().references(() => customers.id, { onDelete: "cascade" }),
    productId: text("product_id").notNull(),
    viewedAt: stamp("viewed_at"),
  },
  (t) => [uniqueIndex("product_views_pk").on(t.customerId, t.productId), index("product_views_viewed").on(t.viewedAt)],
);

/** Addresses that clicked "unsubscribe" in a reminder. They never get reminders again. */
export const emailOptOuts = sqliteTable("email_opt_outs", {
  email: text("email").primaryKey(),
  createdAt: createdAt(),
});

/** Signed-in browsers. Only a SHA-256 of the cookie value is stored. */
export const customerSessions = sqliteTable(
  "customer_sessions",
  {
    tokenHash: text("token_hash").primaryKey(),
    customerId: text("customer_id").notNull().references(() => customers.id, { onDelete: "cascade" }),
    expiresAt: ts("expires_at").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("customer_sessions_customer").on(t.customerId)],
);

/** One-time email links: "verify" (confirm email) and "reset" (new password). Hashed like sessions. */
export const AUTH_TOKEN_KINDS = ["verify", "reset"] as const;
export const authTokens = sqliteTable(
  "auth_tokens",
  {
    tokenHash: text("token_hash").primaryKey(),
    customerId: text("customer_id").notNull().references(() => customers.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: AUTH_TOKEN_KINDS }).notNull(),
    expiresAt: ts("expires_at").notNull(),
    usedAt: ts("used_at"),
    createdAt: createdAt(),
  },
  (t) => [index("auth_tokens_customer").on(t.customerId, t.kind)],
);

/** Owner-editable settings, one JSON value per key (e.g. "theme": the homepage look set in /admin/theme). */
export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value", { mode: "json" }).$type<unknown>().notNull(),
  updatedAt: stamp("updated_at"),
});

/**
 * The daily design bot's drafts: one per category per day. A draft is a hidden
 * product (and a Printful product) until the owner approves or skips it.
 */
export const DESIGN_DRAFT_STATUSES = ["draft", "ready", "emailed", "approved", "skipped", "failed"] as const;
export const designDrafts = sqliteTable(
  "design_drafts",
  {
    id: id(),
    day: text("day").notNull(), // YYYY-MM-DD (UTC) of the run that made it
    category: text("category").notNull(),
    phraseId: text("phrase_id").notNull().unique(), // each phrase is only ever used once
    layout: text("layout").notNull(),
    garment: text("garment", { enum: ["tee", "hoodie"] }).notNull(),
    serial: integer("serial").notNull(),
    status: text("status", { enum: DESIGN_DRAFT_STATUSES }).notNull().default("draft"),
    productId: text("product_id"),
    printfulProductId: text("printful_product_id"),
    mockupTask: text("mockup_task"),
    files: text("files", { mode: "json" }).$type<{ dark?: string; light?: string }>().notNull().default({}),
    /** Printful's cost for the cheapest size, from an order estimate (to Canada). */
    cost: text("cost", { mode: "json" }).$type<{ currency: string; item: number; shipping: number } | null>(),
    error: text("error"),
    decidedAt: ts("decided_at"),
    createdAt: createdAt(),
  },
  (t) => [index("design_drafts_day").on(t.day), index("design_drafts_status").on(t.status)],
);
