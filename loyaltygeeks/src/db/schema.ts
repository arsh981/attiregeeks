import {
  pgTable,
  pgEnum,
  text,
  integer,
  boolean,
  timestamp,
  date,
  jsonb,
  doublePrecision,
  uuid,
  uniqueIndex,
  index,
  primaryKey,
} from "drizzle-orm/pg-core";

import type { DeliverySettings, DropoffAddress } from "@/lib/delivery";
import type { WeekHours } from "@/lib/hours";
import type { Tier } from "@/lib/loyalty";
import type { ItemOption } from "@/lib/menu-options";

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const roleEnum = pgEnum("role", ["owner", "manager", "staff"]);
export const orderStatusEnum = pgEnum("order_status", [
  "received",
  "preparing",
  "ready",
  "completed",
  "cancelled",
]);
export const orderChannelEnum = pgEnum("order_channel", ["online", "in_store"]);
export const pointsTypeEnum = pgEnum("points_type", ["earn", "redeem", "bonus", "adjust"]);
export const reviewSourceEnum = pgEnum("review_source", ["google", "private", "other"]);
export const reviewStatusEnum = pgEnum("review_status", ["new", "drafted", "replied"]);
export const automationTypeEnum = pgEnum("automation_type", ["win_back", "birthday", "review_request"]);
export const messageChannelEnum = pgEnum("message_channel", ["email", "sms"]);
export const messageStatusEnum = pgEnum("message_status", ["queued", "sent", "failed", "skipped"]);
export const paymentMethodEnum = pgEnum("payment_method", ["pay_at_pickup", "card"]);
export const planEnum = pgEnum("plan", ["trial", "active"]);
export const paymentStatusEnum = pgEnum("payment_status", ["unpaid", "pending", "paid", "refunded", "failed"]);
export const fulfillmentEnum = pgEnum("fulfillment", ["pickup", "delivery"]);
export const staffActionEnum = pgEnum("staff_action", [
  "purchase",
  "visit",
  "redeem",
  "gift_sell",
  "gift_spend",
  "credit_add",
  "credit_spend",
  "review_request",
  "offer_use",
  "stamp_redeem",
  "vip_sell",
]);

/** A business (brand). A franchise is one organization with many locations. */
export const organizations = pgTable("organizations", {
  id: id(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  // Loyalty rules (org-wide so points work across every location)
  pointsPerDollar: integer("points_per_dollar").notNull().default(10),
  rewardThreshold: integer("reward_threshold").notNull().default(1000),
  rewardValueCents: integer("reward_value_cents").notNull().default(1000),
  // VIP tiers by lifetime points (empty = tiers off) and points for joining.
  tiers: jsonb("tiers").$type<Tier[]>().notNull().default([]),
  joinBonusPoints: integer("join_bonus_points").notNull().default(0),
  // Staff scanner: points for a visit check-in (0 = off), how often one customer can
  // check in, whether purchases need a receipt photo, and the review prompt after a sale.
  visitPoints: integer("visit_points").notNull().default(50),
  visitCooldownHours: integer("visit_cooldown_hours").notNull().default(4),
  requireReceiptPhoto: boolean("require_receipt_photo").notNull().default(false),
  scannerReviewPrompt: boolean("scanner_review_prompt").notNull().default(true),
  taxRateBps: integer("tax_rate_bps").notNull().default(0), // 500 = 5%
  // Reviews
  googleReviewUrl: text("google_review_url"),
  brandVoice: text("brand_voice").notNull().default("Warm, friendly and brief."),
  // Payments
  // Old account for the whole business, only for payments taken with it. Each location has its own now.
  stripeAccountId: text("stripe_account_id"),
  stripeCardPaymentsActive: boolean("stripe_card_payments_active").notNull().default(false),
  allowPayAtPickup: boolean("allow_pay_at_pickup").notNull().default(true),
  currency: text("currency").notNull().default("usd"),
  // Access: "trial" until trialEndsAt (null = no end date), "active" = full access. suspendedAt blocks access.
  plan: planEnum("plan").notNull().default("trial"),
  trialEndsAt: timestamp("trial_ends_at", { withTimezone: true }),
  suspendedAt: timestamp("suspended_at", { withTimezone: true }),
  // Deleted from /admin: off everywhere, restorable for a month, then erased (see server/platform.ts).
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  deletedBy: text("deleted_by"),
  // LoyaltyGeeks plan billing (subscription on the platform's own Stripe account)
  stripeCustomerId: text("stripe_customer_id"),
  stripeSubscriptionId: text("stripe_subscription_id"),
  billingPlan: text("billing_plan"), // starter | growth | pro
  subscriptionStatus: text("subscription_status"), // Stripe status: active, trialing, past_due, canceled...
  currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
  // Signed up by installing the LoyaltyGeeks app from Clover: free, no plan billing (Clover's App Market rules).
  freeViaClover: boolean("free_via_clover").notNull().default(false),
  createdAt: createdAt(),
});

export const locations = pgTable(
  "locations",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    address: text("address"),
    phone: text("phone"),
    googleReviewUrl: text("google_review_url"), // overrides org-level link
    acceptingOrders: boolean("accepting_orders").notNull().default(true),
    isFranchise: boolean("is_franchise").notNull().default(false),
    // Card payments go straight to this location's own Stripe account (Connect, direct charges): stores can have different owners.
    stripeAccountId: text("stripe_account_id"),
    stripeCardPaymentsActive: boolean("stripe_card_payments_active").notNull().default(false),
    // Online ordering: opening hours in the location's own time zone (null = always open), and delivery (null = off).
    hours: jsonb("hours").$type<WeekHours>(),
    timeZone: text("time_zone").notNull().default("America/Vancouver"),
    delivery: jsonb("delivery").$type<DeliverySettings>(),
    // Put new online orders on this location's Clover too. Kept here, not on the connection, so reconnecting Clover doesn't lose it.
    ordersToClover: boolean("orders_to_clover").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("locations_org_slug").on(t.orgId, t.slug)],
);

/**
 * Link names a business used before. They still open its pages and are never given to another
 * business, so the row stays (without the business) after the business is erased.
 */
export const orgOldLinks = pgTable(
  "org_old_links",
  {
    slug: text("slug").primaryKey(),
    orgId: uuid("org_id").references(() => organizations.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("org_old_links_org").on(t.orgId)],
);

/** The same for a location's link name, within its business. */
export const locationOldLinks = pgTable(
  "location_old_links",
  {
    orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    locationId: uuid("location_id").notNull().references(() => locations.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.slug] })],
);

export const users = pgTable("users", {
  id: id(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  createdAt: createdAt(),
});

/** Staff access. locationId null = access to every location in the org. */
export const memberships = pgTable(
  "memberships",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    locationId: uuid("location_id").references(() => locations.id, { onDelete: "cascade" }),
    role: roleEnum("role").notNull().default("staff"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("memberships_user_org").on(t.userId, t.orgId)],
);

export const sessions = pgTable("sessions", {
  id: text("id").primaryKey(), // sha256 of the cookie token
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
});

/**
 * Platform admins added from /admin. Everyone in PLATFORM_ADMIN_EMAILS is an admin too;
 * those can't be removed from the UI.
 */
export const platformAdmins = pgTable("platform_admins", {
  email: text("email").primaryKey(),
  addedBy: text("added_by"),
  createdAt: createdAt(),
});

/** One-time links that let a new owner (created by a platform admin) choose their password. */
export const setupTokens = pgTable("setup_tokens", {
  id: text("id").primaryKey(), // sha256 of the token in the link
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: createdAt(),
});

export const menuCategories = pgTable("menu_categories", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const menuItems = pgTable("menu_items", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  categoryId: uuid("category_id").references(() => menuCategories.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  description: text("description"),
  priceCents: integer("price_cents").notNull(),
  // Sizes, extras and other choices the customer makes (see lib/menu-options.ts).
  options: jsonb("options").$type<ItemOption[]>().notNull().default([]),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
});

/**
 * One photo per menu item, shrunk in the browser to two JPEGs (base64): a small square for the
 * ordering page's list and a bigger one for when a customer taps it (see lib/menu-photo.ts).
 * Its own table, so reading the menu never loads image data.
 */
export const menuPhotos = pgTable("menu_photos", {
  itemId: uuid("item_id").primaryKey().references(() => menuItems.id, { onDelete: "cascade" }),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  small: text("small").notNull(),
  large: text("large").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** One CRM contact per person per organization, shared across locations. */
export const customers = pgTable(
  "customers",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    homeLocationId: uuid("home_location_id").references(() => locations.id, { onDelete: "set null" }),
    name: text("name"),
    email: text("email"),
    phone: text("phone"),
    birthday: date("birthday"),
    tags: text("tags").array().notNull().default([]),
    marketingOptIn: boolean("marketing_opt_in").notNull().default(false),
    pointsBalance: integer("points_balance").notNull().default(0),
    lifetimePoints: integer("lifetime_points").notNull().default(0),
    totalSpentCents: integer("total_spent_cents").notNull().default(0),
    visitCount: integer("visit_count").notNull().default(0),
    // Store credit (money the business owes the customer, spent at the till).
    creditCents: integer("credit_cents").notNull().default(0),
    lastVisitAt: timestamp("last_visit_at", { withTimezone: true }),
    // Set when the person unsubscribes (email link) or texts STOP. Blocks all messages.
    unsubscribedAt: timestamp("unsubscribed_at", { withTimezone: true }),
    // Wallet cards: when the card's contents last changed (drives Apple Wallet updates),
    // and when a Google Wallet card was first handed out (only those get pushed to Google).
    walletUpdatedAt: timestamp("wallet_updated_at", { withTimezone: true }).notNull().defaultNow(),
    googleWalletAt: timestamp("google_wallet_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("customers_org_phone").on(t.orgId, t.phone),
    uniqueIndex("customers_org_email").on(t.orgId, t.email),
  ],
);

export const orders = pgTable(
  "orders",
  {
    id: id(),
    number: integer("number").generatedAlwaysAsIdentity(),
    orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    locationId: uuid("location_id").notNull().references(() => locations.id, { onDelete: "cascade" }),
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
    channel: orderChannelEnum("channel").notNull(),
    status: orderStatusEnum("status").notNull().default("received"),
    subtotalCents: integer("subtotal_cents").notNull(),
    discountCents: integer("discount_cents").notNull().default(0),
    taxCents: integer("tax_cents").notNull().default(0),
    // Delivery orders only. Both are part of the total; the tip goes to the driver in full.
    deliveryFeeCents: integer("delivery_fee_cents").notNull().default(0),
    tipCents: integer("tip_cents").notNull().default(0),
    totalCents: integer("total_cents").notNull(),
    fulfillment: fulfillmentEnum("fulfillment").notNull().default("pickup"),
    pointsEarned: integer("points_earned").notNull().default(0),
    pointsRedeemed: integer("points_redeemed").notNull().default(0),
    pickupName: text("pickup_name"),
    notes: text("notes"),
    paymentMethod: paymentMethodEnum("payment_method").notNull().default("pay_at_pickup"),
    paymentStatus: paymentStatusEnum("payment_status").notNull().default("unpaid"),
    // The account that took (or is taking) this payment; refunds go back through it. Null on orders from before locations had their own.
    stripeAccountId: text("stripe_account_id"),
    stripeCheckoutSessionId: text("stripe_checkout_session_id"),
    stripePaymentIntentId: text("stripe_payment_intent_id"),
    createdAt: createdAt(),
  },
  (t) => [index("orders_location_created").on(t.locationId, t.createdAt)],
);

export const orderItems = pgTable("order_items", {
  id: id(),
  orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
  menuItemId: uuid("menu_item_id").references(() => menuItems.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  choices: text("choices"), // "Large, Extra cheese"
  unitPriceCents: integer("unit_price_cents").notNull(),
  quantity: integer("quantity").notNull(),
});

/** The drop-off of a delivery order. Status values are in lib/delivery.ts. */
export const deliveries = pgTable("deliveries", {
  orderId: uuid("order_id").primaryKey().references(() => orders.id, { onDelete: "cascade" }),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  status: text("status").notNull().default("waiting"),
  courier: text("courier"), // uber | doordash | own, once booked
  address: jsonb("address").$type<DropoffAddress>().notNull(),
  contactName: text("contact_name").notNull(),
  contactPhone: text("contact_phone").notNull(),
  // Our reference at the courier is the order id plus this number. It goes up when a cancelled booking is replaced.
  attempt: integer("attempt").notNull().default(1),
  externalId: text("external_id"), // the courier's own id
  costCents: integer("cost_cents"), // what the courier charges the business
  trackingUrl: text("tracking_url"),
  driverName: text("driver_name"),
  driverPhone: text("driver_phone"),
  error: text("error"),
  checkedAt: timestamp("checked_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** One location's own Uber Direct or DoorDash Drive account. Stores can have different owners, so accounts are never shared. */
export const courierConnections = pgTable(
  "courier_connections",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    locationId: uuid("location_id").notNull().references(() => locations.id, { onDelete: "cascade" }),
    courier: text("courier").notNull(), // uber | doordash
    keys: text("keys").notNull(), // encrypted JSON
    test: boolean("test").notNull().default(false), // test keys: no real driver comes
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("courier_connections_location_courier").on(t.locationId, t.courier)],
);

export const pointsTransactions = pgTable("points_transactions", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  customerId: uuid("customer_id").notNull().references(() => customers.id, { onDelete: "cascade" }),
  locationId: uuid("location_id").references(() => locations.id, { onDelete: "set null" }),
  orderId: uuid("order_id").references(() => orders.id, { onDelete: "set null" }),
  type: pointsTypeEnum("type").notNull(),
  points: integer("points").notNull(), // negative for redeem
  // What these points were worth in cents when given or used, same sign as points (fractions kept).
  // Fixed at the time, so later rule changes don't alter past rewards fund reports. Null on older rows.
  valueCents: doublePrecision("value_cents"),
  note: text("note"),
  createdAt: createdAt(),
});

/** Rewards menu: things a customer can spend points on, free items or bigger money-off levels. */
export const rewards = pgTable(
  "rewards",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    pointsCost: integer("points_cost").notNull(),
    // Set on money-off rewards ("$10 off"), which also work on online orders. Null = a free item, counter only.
    valueCents: integer("value_cents"),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [index("rewards_org").on(t.orgId)],
);

/** An iPhone that added a customer's Apple Wallet card and wants update pushes. */
export const appleWalletRegistrations = pgTable(
  "apple_wallet_registrations",
  {
    id: id(),
    deviceLibraryId: text("device_library_id").notNull(),
    pushToken: text("push_token").notNull(),
    customerId: uuid("customer_id").notNull().references(() => customers.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("apple_wallet_device_customer").on(t.deviceLibraryId, t.customerId),
    index("apple_wallet_customer").on(t.customerId),
  ],
);

export type SegmentRules = {
  minVisits?: number;
  maxVisits?: number;
  minSpentCents?: number;
  inactiveDays?: number; // last visit at least N days ago
  activeWithinDays?: number; // last visit within N days
  birthdayMonth?: number; // 1-12
  tag?: string;
  locationId?: string;
  minPoints?: number;
  marketingOptInOnly?: boolean;
};

export const segments = pgTable("segments", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  rules: jsonb("rules").$type<SegmentRules>().notNull().default({}),
  createdAt: createdAt(),
});

export const reviews = pgTable("reviews", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  locationId: uuid("location_id").references(() => locations.id, { onDelete: "set null" }),
  customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
  source: reviewSourceEnum("source").notNull(),
  rating: integer("rating").notNull(),
  authorName: text("author_name"),
  body: text("body"),
  replyDraft: text("reply_draft"),
  replyText: text("reply_text"),
  status: reviewStatusEnum("status").notNull().default("new"),
  createdAt: createdAt(),
});

export const reviewRequests = pgTable("review_requests", {
  id: id(),
  token: text("token").notNull().unique(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  locationId: uuid("location_id").references(() => locations.id, { onDelete: "set null" }),
  customerId: uuid("customer_id").notNull().references(() => customers.id, { onDelete: "cascade" }),
  orderId: uuid("order_id").references(() => orders.id, { onDelete: "set null" }),
  respondedAt: timestamp("responded_at", { withTimezone: true }),
  createdAt: createdAt(),
});

export type AutomationConfig = {
  inactiveDays?: number; // win-back
  bonusPoints?: number;
  subject?: string;
  message?: string; // supports {name}, {business}, {points}, {link}
  delayHours?: number; // review request
};

export const automations = pgTable(
  "automations",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    type: automationTypeEnum("type").notNull(),
    enabled: boolean("enabled").notNull().default(false),
    config: jsonb("config").$type<AutomationConfig>().notNull().default({}),
    lastRunAt: timestamp("last_run_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("automations_org_type").on(t.orgId, t.type)],
);

/** Outbox of every message sent to a customer (email/SMS). */
export const messages = pgTable("messages", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
  automationType: automationTypeEnum("automation_type"),
  channel: messageChannelEnum("channel").notNull(),
  to: text("to").notNull(),
  subject: text("subject"),
  body: text("body").notNull(),
  status: messageStatusEnum("status").notNull().default("queued"),
  dedupeKey: text("dedupe_key").unique(), // stops double-sends, e.g. birthday:2026:<customer>
  providerId: text("provider_id"), // Resend email id / Twilio message SID
  error: text("error"),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  createdAt: createdAt(),
});

/** Gift cards sold at the till or from the dashboard. Spent by code (typed or scanned). */
export const giftCards = pgTable(
  "gift_cards",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    initialCents: integer("initial_cents").notNull(),
    balanceCents: integer("balance_cents").notNull(),
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
    locationId: uuid("location_id").references(() => locations.id, { onDelete: "set null" }),
    issuedBy: uuid("issued_by").references(() => users.id, { onDelete: "set null" }),
    disabledAt: timestamp("disabled_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("gift_cards_org_code").on(t.orgId, t.code), index("gift_cards_customer").on(t.customerId)],
);

/**
 * Shift log: every action a team member takes at the counter (scanner or dashboard).
 * clientRef makes offline scans safe to sync more than once.
 */
export const staffActions = pgTable(
  "staff_actions",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    locationId: uuid("location_id").references(() => locations.id, { onDelete: "set null" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
    giftCardId: uuid("gift_card_id").references(() => giftCards.id, { onDelete: "set null" }),
    orderId: uuid("order_id").references(() => orders.id, { onDelete: "set null" }),
    action: staffActionEnum("action").notNull(),
    points: integer("points").notNull().default(0),
    amountCents: integer("amount_cents").notNull().default(0),
    note: text("note"),
    hasReceipt: boolean("has_receipt").notNull().default(false),
    offline: boolean("offline").notNull().default(false),
    clientRef: text("client_ref").unique(),
    /** reversed = a manager took the points back (who and when below). */
    status: text("status").$type<"done" | "reversed">().notNull().default("done"),
    decidedBy: uuid("decided_by").references(() => users.id, { onDelete: "set null" }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index("staff_actions_org_created").on(t.orgId, t.createdAt),
    index("staff_actions_customer").on(t.customerId, t.createdAt),
  ],
);

/** Receipt photo taken by staff for a points add (JPEG, base64, downscaled on the phone). */
export const receiptPhotos = pgTable("receipt_photos", {
  actionId: uuid("action_id")
    .primaryKey()
    .references(() => staffActions.id, { onDelete: "cascade" }),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  mime: text("mime").notNull(),
  data: text("data").notNull(),
  createdAt: createdAt(),
});

/**
 * A Clover POS merchant linked to one location. Tokens are encrypted (see server/clover.ts).
 * Each Clover merchant account is one store, so it maps to exactly one location.
 */
export const cloverConnections = pgTable(
  "clover_connections",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    locationId: uuid("location_id").notNull().references(() => locations.id, { onDelete: "cascade" }),
    merchantId: text("merchant_id").notNull().unique(),
    merchantName: text("merchant_name"),
    accessToken: text("access_token").notNull(),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshToken: text("refresh_token"),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    lastEventAt: timestamp("last_event_at", { withTimezone: true }),
    lastError: text("last_error"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("clover_connections_location").on(t.locationId)],
);

/** Points given for one Clover order, so repeat webhooks and refunds only apply the difference. */
export const cloverOrders = pgTable(
  "clover_orders",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    locationId: uuid("location_id").notNull().references(() => locations.id, { onDelete: "cascade" }),
    merchantId: text("merchant_id").notNull(),
    cloverOrderId: text("clover_order_id").notNull(),
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
    orderId: uuid("order_id").references(() => orders.id, { onDelete: "set null" }),
    earnableCents: integer("earnable_cents").notNull().default(0),
    pointsAwarded: integer("points_awarded").notNull().default(0),
    tierBonusPct: integer("tier_bonus_pct").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("clover_orders_merchant_order").on(t.merchantId, t.cloverOrderId)],
);

/** An online order we put on a location's Clover. Its payments there never earn points or count as another sale. */
export const cloverSentOrders = pgTable(
  "clover_sent_orders",
  {
    orderId: uuid("order_id").primaryKey().references(() => orders.id, { onDelete: "cascade" }),
    merchantId: text("merchant_id").notNull(),
    cloverOrderId: text("clover_order_id"),
    // sending | sent | failed (not on Clover) | unsure (no answer, may be on Clover) | removed
    status: text("status").notNull().default("sending"),
    printed: boolean("printed").notNull().default(false), // Clover accepted the print request
    error: text("error"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("clover_sent_orders_clover").on(t.merchantId, t.cloverOrderId)],
);

/** A business's wallet card look: colors (hex) and when it last changed (cache-busts images). */
export const cardDesigns = pgTable("card_designs", {
  orgId: uuid("org_id")
    .primaryKey()
    .references(() => organizations.id, { onDelete: "cascade" }),
  backgroundColor: text("background_color").notNull(),
  textColor: text("text_color").notNull(),
  labelColor: text("label_color").notNull(),
  /** "qr" or "code128" (a barcode). */
  barcode: text("barcode").notNull().default("qr"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Card images a business uploaded (base64 PNG), by wallet file name, e.g. logo@2x.png, strip.png. */
export const cardImages = pgTable(
  "card_images",
  {
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    data: text("data").notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("card_images_org_name").on(t.orgId, t.name)],
);

/**
 * Optional loyalty features (see lib/features.ts). No row = off. Each business switches
 * them on and off from Dashboard > Features; config holds that feature's settings.
 */
export const loyaltyFeatures = pgTable(
  "loyalty_features",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    enabled: boolean("enabled").notNull().default(false),
    config: jsonb("config").$type<Record<string, unknown>>().notNull().default({}),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("loyalty_features_org_key").on(t.orgId, t.key)],
);

/** A deal sent to a group of customers. Each of them can use it once until it ends. */
export const offers = pgTable(
  "offers",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    /** Who it went to, in words, as it was when sent. */
    audience: text("audience").notNull(),
    /** Also sent by these, on top of showing on the customer's card. */
    viaSms: boolean("via_sms").notNull().default(false),
    viaEmail: boolean("via_email").notNull().default(false),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("offers_org").on(t.orgId, t.createdAt)],
);

export const offerRecipients = pgTable(
  "offer_recipients",
  {
    id: id(),
    offerId: uuid("offer_id").notNull().references(() => offers.id, { onDelete: "cascade" }),
    customerId: uuid("customer_id").notNull().references(() => customers.id, { onDelete: "cascade" }),
    /** When its messages and wallet update went out. Null = still to send. */
    sentAt: timestamp("sent_at", { withTimezone: true }),
    usedAt: timestamp("used_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("offer_recipients_offer_customer").on(t.offerId, t.customerId), index("offer_recipients_customer").on(t.customerId)],
);

/** Someone who joined through a friend's link. Both get points after the friend's first purchase. */
export const referrals = pgTable(
  "referrals",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    referrerId: uuid("referrer_id").notNull().references(() => customers.id, { onDelete: "cascade" }),
    friendId: uuid("friend_id").notNull().unique().references(() => customers.id, { onDelete: "cascade" }),
    /** The purchase that paid out, and what each side got (taken back if it's cancelled). */
    orderId: uuid("order_id").references(() => orders.id, { onDelete: "set null" }),
    referrerPoints: integer("referrer_points").notNull().default(0),
    friendPoints: integer("friend_points").notNull().default(0),
    rewardedAt: timestamp("rewarded_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("referrals_referrer").on(t.referrerId)],
);

export const challenges = pgTable(
  "challenges",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** visits = purchase days this month, spend = cents this month, streak = weeks in a row. */
    kind: text("kind").$type<"visits" | "spend" | "streak">().notNull(),
    target: integer("target").notNull(),
    bonusPoints: integer("bonus_points").notNull(),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [index("challenges_org").on(t.orgId)],
);

export const challengeCompletions = pgTable(
  "challenge_completions",
  {
    id: id(),
    challengeId: uuid("challenge_id").notNull().references(() => challenges.id, { onDelete: "cascade" }),
    customerId: uuid("customer_id").notNull().references(() => customers.id, { onDelete: "cascade" }),
    /** The month (2026-12-01) or, for streaks, the week it was completed in, so it pays once. */
    period: date("period").notNull(),
    points: integer("points").notNull(),
    orderId: uuid("order_id").references(() => orders.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("challenge_completions_once").on(t.challengeId, t.customerId, t.period), index("challenge_completions_order").on(t.orderId)],
);

/** Stamps used up on a free item. Stamps earned are counted from purchases, so refunds correct themselves. */
export const stampRedemptions = pgTable(
  "stamp_redemptions",
  {
    id: id(),
    orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    customerId: uuid("customer_id").notNull().references(() => customers.id, { onDelete: "cascade" }),
    stamps: integer("stamps").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("stamp_redemptions_customer").on(t.customerId)],
);

/** Paid VIP membership. Active while expiresAt is in the future. */
export const vipMembers = pgTable("vip_members", {
  customerId: uuid("customer_id")
    .primaryKey()
    .references(() => customers.id, { onDelete: "cascade" }),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
});

/** Plan limit warnings already sent, one per limit and period (key like "resend-daily:2026-12-28"). */
export const usageAlerts = pgTable("usage_alerts", {
  key: text("key").primaryKey(),
  sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Browsers that asked for a notification on every new online order. A row belongs to a sign-in, so
 * logging out (or a sign-in running out) stops the notifications on that device.
 */
export const orderPushSubscriptions = pgTable(
  "order_push_subscriptions",
  {
    id: id(),
    endpoint: text("endpoint").notNull().unique(),
    sessionId: text("session_id").notNull().references(() => sessions.id, { onDelete: "cascade" }),
    orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    /** null = every location this person can see */
    locationId: uuid("location_id").references(() => locations.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [index("order_push_subscriptions_org").on(t.orgId)],
);

/** The key pair that identifies LoyaltyGeeks to browsers' push services. One row, made on first use. */
export const pushKeys = pgTable("push_keys", {
  id: integer("id").primaryKey(),
  publicKey: text("public_key").notNull(),
  privateJwk: jsonb("private_jwk").$type<JsonWebKey>().notNull(),
});
