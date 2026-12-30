import "server-only";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db, schema, type Tx } from "@/db";
import {
  cloverHosts,
  cloverOrderPoints,
  earnableCents,
  type CloverEnv,
  type CloverEvent,
  type CloverMoney,
  type CloverPayment,
  type CloverRegion,
  parseCardScan,
} from "@/lib/clover";
import type { CloverItem } from "@/lib/menu-import";
import { applyPoints, recordVisit, upsertCustomer } from "./customers";
import { afterPurchase, undoPurchaseBonuses } from "./extras";
import { earnBonusPct } from "./features";
import { orgHasAccess, setFreeViaClover } from "./platform";
import { appUrl } from "./messaging";
import { findCustomerByMember, memberNumber } from "./wallet";
import { isOurCloverOrder } from "./clover-orders";

/**
 * Clover POS: a business connects each location to its Clover merchant account, and every
 * sale rung up on Clover with a customer attached earns points here automatically.
 *
 * Platform setup (one Clover app for all businesses), as Worker secrets:
 *   CLOVER_APP_ID, CLOVER_APP_SECRET   App ID and App Secret from the Clover developer dashboard
 *   CLOVER_WEBHOOK_AUTH_CODE           App Settings > Webhooks > "Clover Auth Code"
 *   CLOVER_ENV                         "sandbox" while testing, else production (default)
 *   CLOVER_REGION                      na (default, US + Canada), eu or la
 */

export type Connection = typeof schema.cloverConnections.$inferSelect;

export function cloverConfig() {
  const appId = process.env.CLOVER_APP_ID?.trim();
  const appSecret = process.env.CLOVER_APP_SECRET?.trim();
  if (!appId || !appSecret) return null;
  const env: CloverEnv = process.env.CLOVER_ENV?.trim().toLowerCase() === "sandbox" ? "sandbox" : "production";
  const r = process.env.CLOVER_REGION?.trim().toLowerCase();
  const region: CloverRegion = r === "eu" || r === "la" ? r : "na";
  return { appId, appSecret, env, region, ...cloverHosts(env, region) };
}

export const cloverCallbackUrl = () => appUrl("/api/clover/callback");

/** Where to send the owner to approve the connection on Clover. */
export function cloverAuthorizeUrl(state: string) {
  const c = cloverConfig();
  if (!c) throw new Error("Clover isn't set up on this platform yet");
  const u = new URL("/oauth/v2/authorize", c.web);
  u.searchParams.set("client_id", c.appId);
  u.searchParams.set("redirect_uri", cloverCallbackUrl());
  u.searchParams.set("state", state);
  return u.toString();
}

// ---------- Token storage (AES-GCM, key derived from the app secret) ----------

async function tokenKey() {
  const c = cloverConfig();
  if (!c) throw new Error("Clover isn't set up on this platform yet");
  const raw = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`loyaltygeeks-clover:${c.appSecret}`));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const unb64 = (s: string) => Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0));

export async function sealToken(plain: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await tokenKey(), new TextEncoder().encode(plain)));
  return `v1.${b64(iv)}.${b64(ct)}`;
}

export async function openToken(sealed: string) {
  const [v, iv, ct] = sealed.split(".");
  if (v !== "v1" || !iv || !ct) throw new Error("Bad stored token");
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, await tokenKey(), unb64(ct));
  return new TextDecoder().decode(pt);
}

// ---------- OAuth ----------

type TokenResponse = {
  access_token: string;
  access_token_expiration?: number;
  refresh_token?: string;
  refresh_token_expiration?: number;
};

/** Clover asks every caller to say who it is (required since April 2026). */
const USER_AGENT = "LoyaltyGeeks/1.0";

const fromUnix = (s?: number) => (s ? new Date(s * 1000) : null);

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", "user-agent": USER_AGENT }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`Clover ${new URL(url).pathname} failed (${res.status})`);
  return (await res.json()) as T;
}

/** What Clover tells us about a merchant, used to pre-fill sign-up for merchants new to LoyaltyGeeks. */
export type CloverMerchantInfo = {
  name: string | null;
  ownerName: string | null;
  email: string | null;
  phone: string | null;
  city: string | null;
};

/** Tokens for a merchant who approved the app, not yet linked to a location. */
export type CloverGrant = {
  merchantId: string;
  accessToken: string;
  accessTokenExpiresAt: number | null;
  refreshToken: string | null;
  refreshTokenExpiresAt: number | null;
  merchant: CloverMerchantInfo;
};

const validMerchantId = (id: string) => /^[A-Z0-9]{6,20}$/i.test(id);

/** Swap the one-time code from the Clover redirect for tokens, and read the merchant's details. */
export async function exchangeCloverCode(merchantId: string, code: string): Promise<CloverGrant> {
  const c = cloverConfig();
  if (!c) throw new Error("Clover isn't set up on this platform yet");
  if (!validMerchantId(merchantId)) throw new Error("Clover sent an unexpected merchant ID");
  const t = await postJson<TokenResponse>(`${c.api}/oauth/v2/token`, { client_id: c.appId, client_secret: c.appSecret, code });
  if (!t.access_token) throw new Error("Clover didn't return an access token");

  const merchant: CloverMerchantInfo = { name: null, ownerName: null, email: null, phone: null, city: null };
  try {
    const m = (await cloverGetWith(c.api, t.access_token, `/v3/merchants/${merchantId}?expand=owner,address`)) as {
      name?: string;
      phoneNumber?: string;
      owner?: { name?: string; email?: string };
      address?: { city?: string };
    };
    merchant.name = m.name?.trim() || null;
    merchant.phone = m.phoneNumber?.trim() || null;
    merchant.ownerName = m.owner?.name?.trim() || null;
    merchant.email = m.owner?.email?.trim() || null;
    merchant.city = m.address?.city?.trim() || null;
  } catch {
    // Details are only for display and pre-filling forms.
  }
  return {
    merchantId,
    accessToken: t.access_token,
    accessTokenExpiresAt: t.access_token_expiration ?? null,
    refreshToken: t.refresh_token ?? null,
    refreshTokenExpiresAt: t.refresh_token_expiration ?? null,
    merchant,
  };
}

/** Link an approved Clover merchant to one of the business's locations (one Clover account per location). */
export async function saveCloverConnection(input: { orgId: string; locationId: string; grant: CloverGrant }) {
  const { grant } = input;
  const [loc] = await db
    .select()
    .from(schema.locations)
    .where(and(eq(schema.locations.id, input.locationId), eq(schema.locations.orgId, input.orgId)));
  if (!loc) throw new Error("Location not found");
  // A deleted business doesn't hold on to its Clover account.
  const [taken] = await db
    .select({ locationId: schema.cloverConnections.locationId })
    .from(schema.cloverConnections)
    .innerJoin(schema.organizations, eq(schema.organizations.id, schema.cloverConnections.orgId))
    .where(and(eq(schema.cloverConnections.merchantId, grant.merchantId), isNull(schema.organizations.deletedAt)));
  if (taken && taken.locationId !== loc.id) {
    throw new Error("That Clover account is already linked to another location. Disconnect it there first.");
  }
  const values = {
    orgId: input.orgId,
    locationId: loc.id,
    merchantId: grant.merchantId,
    merchantName: grant.merchant.name,
    accessToken: await sealToken(grant.accessToken),
    accessTokenExpiresAt: fromUnix(grant.accessTokenExpiresAt ?? undefined),
    refreshToken: grant.refreshToken ? await sealToken(grant.refreshToken) : null,
    refreshTokenExpiresAt: fromUnix(grant.refreshTokenExpiresAt ?? undefined),
    lastError: null,
  };
  const row = await db.transaction(async (tx) => {
    // One Clover account per location: replace whatever was linked here before.
    await tx.delete(schema.cloverConnections).where(eq(schema.cloverConnections.locationId, loc.id));
    const [row] = await tx
      .insert(schema.cloverConnections)
      .values(values)
      .onConflictDoUpdate({ target: schema.cloverConnections.merchantId, set: values })
      .returning();
    return row;
  });
  // Clover businesses use LoyaltyGeeks free, including ones already on a paid plan.
  await setFreeViaClover(input.orgId);
  return row;
}

/** Swap the one-time code from the Clover redirect for tokens and link the merchant to a location. */
export async function connectClover(input: { orgId: string; locationId: string; merchantId: string; code: string }) {
  if (!validMerchantId(input.merchantId)) throw new Error("Clover sent an unexpected merchant ID");
  const [loc] = await db
    .select()
    .from(schema.locations)
    .where(and(eq(schema.locations.id, input.locationId), eq(schema.locations.orgId, input.orgId)));
  if (!loc) throw new Error("Location not found");
  const [taken] = await db.select().from(schema.cloverConnections).where(eq(schema.cloverConnections.merchantId, input.merchantId));
  if (taken && taken.locationId !== loc.id) {
    throw new Error("That Clover account is already linked to another location. Disconnect it there first.");
  }
  const grant = await exchangeCloverCode(input.merchantId, input.code);
  return saveCloverConnection({ orgId: input.orgId, locationId: loc.id, grant });
}

// ---------- Installs from Clover by merchants new to LoyaltyGeeks ----------

/**
 * A merchant who installed the app from Clover but has no LoyaltyGeeks login yet: their
 * approved grant waits in an encrypted cookie while they sign up (pre-filled from Clover)
 * or log in, then it's linked to their location.
 */
export const CLOVER_PENDING_COOKIE = "lg_clover_pending";
const PENDING_MINUTES = 30;

export async function sealPendingGrant(grant: CloverGrant) {
  return sealToken(JSON.stringify({ ...grant, exp: Date.now() + PENDING_MINUTES * 60_000 }));
}

export async function openPendingGrant(sealed: string | undefined | null): Promise<CloverGrant | null> {
  if (!sealed) return null;
  try {
    const g = JSON.parse(await openToken(sealed)) as CloverGrant & { exp?: number };
    if (!g.exp || g.exp < Date.now() || !validMerchantId(g.merchantId) || !g.accessToken) return null;
    return g;
  } catch {
    return null;
  }
}

export const pendingCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: PENDING_MINUTES * 60,
};

export async function disconnectClover(orgId: string, locationId: string) {
  await db
    .delete(schema.cloverConnections)
    .where(and(eq(schema.cloverConnections.orgId, orgId), eq(schema.cloverConnections.locationId, locationId)));
}

/** A working access token, refreshed first if it is about to expire. */
async function accessToken(conn: Connection): Promise<string> {
  const c = cloverConfig();
  if (!c) throw new Error("Clover isn't set up on this platform yet");
  const soon = Date.now() + 2 * 60_000;
  if (!conn.accessTokenExpiresAt || conn.accessTokenExpiresAt.getTime() > soon || !conn.refreshToken) {
    return openToken(conn.accessToken);
  }
  const t = await postJson<TokenResponse>(`${c.api}/oauth/v2/refresh`, {
    client_id: c.appId,
    refresh_token: await openToken(conn.refreshToken),
  });
  await db
    .update(schema.cloverConnections)
    .set({
      accessToken: await sealToken(t.access_token),
      accessTokenExpiresAt: fromUnix(t.access_token_expiration),
      ...(t.refresh_token && { refreshToken: await sealToken(t.refresh_token) }),
      ...(t.refresh_token_expiration && { refreshTokenExpiresAt: fromUnix(t.refresh_token_expiration) }),
    })
    .where(eq(schema.cloverConnections.id, conn.id));
  return t.access_token;
}

async function cloverGetWith(api: string, token: string, path: string): Promise<unknown> {
  const res = await fetch(`${api}${path}`, { headers: { authorization: `Bearer ${token}`, accept: "application/json", "user-agent": USER_AGENT } });
  if (!res.ok) throw new CloverApiError(`Clover GET ${path.split("?")[0]} failed (${res.status})`, res.status);
  return res.json();
}

/** Clover answered with an error. 401 and 403 mean it won't let us read that (no permission, or disconnected). */
export class CloverApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function cloverGet(conn: Connection, path: string) {
  const c = cloverConfig();
  if (!c) throw new Error("Clover isn't set up on this platform yet");
  return cloverGetWith(c.api, await accessToken(conn), path);
}

/** Change something on Clover. Throws CloverApiError when Clover says no; any other error means we can't be sure. */
export async function cloverSend(conn: Connection, method: "POST" | "DELETE", path: string, body?: unknown): Promise<unknown> {
  const c = cloverConfig();
  if (!c) throw new Error("Clover isn't set up on this platform yet");
  const token = await fresh(conn)
    .then(accessToken)
    .catch(() => {
      // Nothing was sent, so this is a sure no.
      throw new CloverApiError("Clover sign-in has run out. Connect Clover again on the POS integrations page", 0);
    });
  const res = await fetch(`${c.api}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      accept: "application/json",
      "user-agent": USER_AGENT,
      ...(body !== undefined && { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const said = await res.text().catch(() => "");
    console.error(`[clover] ${method} ${path} ${res.status}: ${said.slice(0, 300)}`);
    throw new CloverApiError(`Clover ${method} ${path.split("/").at(-1)} failed (${res.status})`, res.status);
  }
  return res.json().catch(() => null);
}

/** The connection as it is now: refresh tokens only work once, and `conn` may still hold a used one. */
async function fresh(conn: Connection): Promise<Connection> {
  const [now] = await db.select().from(schema.cloverConnections).where(eq(schema.cloverConnections.id, conn.id));
  return now ?? conn;
}

// ---------- Points ----------

export type CloverContact = { name: string | null; phone: string | null; email: string | null };

/**
 * Bring one Clover order's points up to date. Safe to call again and again: it only applies
 * the difference from what was given before, so repeat webhooks do nothing and refunds
 * take points back. Orders without a customer with a phone or email earn nothing until
 * staff attach one on Clover.
 */
export async function applyCloverOrder(input: {
  conn: Pick<Connection, "orgId" | "locationId" | "merchantId">;
  cloverOrderId: string;
  earnableCents: number;
  contact: CloverContact | null;
}) {
  const { conn } = input;
  return db.transaction(async (tx) => {
    await tx
      .insert(schema.cloverOrders)
      .values({ orgId: conn.orgId, locationId: conn.locationId, merchantId: conn.merchantId, cloverOrderId: input.cloverOrderId })
      .onConflictDoNothing();
    const [rec] = await tx
      .select()
      .from(schema.cloverOrders)
      .where(and(eq(schema.cloverOrders.merchantId, conn.merchantId), eq(schema.cloverOrders.cloverOrderId, input.cloverOrderId)))
      .for("update");
    const [org] = await tx.select().from(schema.organizations).where(eq(schema.organizations.id, conn.orgId));
    if (!org) throw new Error("Business not found");
    const earnable = Math.max(0, Math.round(input.earnableCents));

    let order: typeof schema.orders.$inferSelect | undefined;
    if (rec.orderId) [order] = await tx.select().from(schema.orders).where(eq(schema.orders.id, rec.orderId));
    // Cancelled from the dashboard: staff took the points back by hand, so leave it alone.
    if (order?.status === "cancelled") {
      await tx.update(schema.cloverOrders).set({ earnableCents: earnable, updatedAt: sql`now()` }).where(eq(schema.cloverOrders.id, rec.id));
      return { points: 0, customerId: rec.customerId, skipped: "cancelled" as const };
    }

    const hasContact = !!(input.contact && (input.contact.phone || input.contact.email));
    let customer: typeof schema.customers.$inferSelect | null = null;
    if (hasContact) {
      try {
        customer = await upsertCustomer(tx, org.id, { ...input.contact!, homeLocationId: conn.locationId });
      } catch {
        customer = null; // unusable phone/email
      }
    } else if (rec.customerId) {
      [customer] = await tx.select().from(schema.customers).where(eq(schema.customers.id, rec.customerId));
    }
    if (!customer) {
      await tx.update(schema.cloverOrders).set({ earnableCents: earnable, updatedAt: sql`now()` }).where(eq(schema.cloverOrders.id, rec.id));
      return { points: 0, customerId: null, skipped: "no_customer" as const };
    }

    let awarded = rec.pointsAwarded;
    // Staff swapped the customer on the Clover order: move the points to the right person.
    if (rec.customerId && rec.customerId !== customer.id && awarded > 0) {
      await takeBack(tx, org.id, rec.customerId, conn.locationId, order?.id ?? null, awarded, "Clover POS: moved to another customer");
      awarded = 0;
      if (order) await undoPurchaseBonuses(tx, order.id);
    } else if (order && earnable === 0) {
      await undoPurchaseBonuses(tx, order.id);
    }

    // Tier, VIP and double points as they were at the sale, so a later refund uses the same rate.
    const bonusPct = order ? rec.tierBonusPct : await earnBonusPct(tx, org, customer);
    const target = cloverOrderPoints(earnable, org.pointsPerDollar, bonusPct);
    const diff = target - awarded;

    if (!order && earnable > 0) {
      [order] = await tx
        .insert(schema.orders)
        .values({
          orgId: org.id,
          locationId: conn.locationId,
          customerId: customer.id,
          channel: "in_store",
          status: "completed",
          subtotalCents: earnable,
          totalCents: earnable,
          pointsEarned: target,
          pickupName: customer.name,
          notes: "Clover POS",
        })
        .returning();
      await recordVisit(tx, customer.id, earnable);
    } else if (order) {
      await tx
        .update(schema.orders)
        .set({ customerId: customer.id, subtotalCents: earnable, totalCents: earnable, pointsEarned: target, pickupName: customer.name })
        .where(eq(schema.orders.id, order.id));
      if (earnable !== rec.earnableCents) {
        await tx
          .update(schema.customers)
          .set({ totalSpentCents: sql`greatest(0, ${schema.customers.totalSpentCents} + ${earnable - rec.earnableCents})` })
          .where(eq(schema.customers.id, customer.id));
      }
    }

    if (diff > 0) {
      await applyPoints(tx, {
        orgId: org.id,
        customerId: customer.id,
        points: diff,
        type: "earn",
        locationId: conn.locationId,
        orderId: order?.id ?? null,
        note: "Clover POS purchase",
      });
    } else if (diff < 0) {
      await takeBack(tx, org.id, customer.id, conn.locationId, order?.id ?? null, -diff, "Clover POS refund");
    }

    await tx
      .update(schema.cloverOrders)
      .set({
        customerId: customer.id,
        orderId: order?.id ?? null,
        earnableCents: earnable,
        pointsAwarded: target,
        tierBonusPct: bonusPct,
        updatedAt: sql`now()`,
      })
      .where(eq(schema.cloverOrders.id, rec.id));
    if (order && earnable > 0) await afterPurchase(tx, order.id);
    return { points: diff, customerId: customer.id, skipped: null };
  });
}

/** Take points back, but never push a balance below zero (they may already be spent). */
async function takeBack(tx: Tx, orgId: string, customerId: string, locationId: string, orderId: string | null, points: number, note: string) {
  const [c] = await tx
    .select({ balance: schema.customers.pointsBalance })
    .from(schema.customers)
    .where(eq(schema.customers.id, customerId))
    .for("update");
  const n = Math.min(points, Math.max(0, c?.balance ?? 0));
  if (n <= 0) return;
  // Take back what the points were worth when given, even if the reward levels changed since.
  const P = schema.pointsTransactions;
  const [given] = orderId
    ? await tx
        .select({ rate: sql<number | null>`sum(${P.valueCents}) / nullif(sum(${P.points}), 0)` })
        .from(P)
        .where(and(eq(P.orderId, orderId), eq(P.type, "earn"), sql`${P.valueCents} is not null`))
    : [];
  await applyPoints(tx, {
    orgId,
    customerId,
    points: -n,
    type: "adjust",
    locationId,
    orderId,
    note,
    valueCents: given?.rate == null ? null : -n * given.rate,
  });
}

type List<T> = { elements?: T[] };

/** Fetch a Clover order (payments, refunds, customer) and bring its points up to date. */
export async function syncCloverOrder(conn: Connection, cloverOrderId: string) {
  const o = (await cloverGet(conn, `/v3/merchants/${conn.merchantId}/orders/${cloverOrderId}?expand=customers,payments,refunds`)) as {
    payments?: List<CloverPayment>;
    refunds?: List<CloverMoney>;
    customers?: List<{ id: string }>;
    externalReferenceId?: string | null;
    note?: string | null;
  };
  // An online order we put on Clover: its points and sale are already counted.
  if (await isOurCloverOrder(conn, cloverOrderId, o)) return null;
  const earnable = earnableCents(o.payments?.elements ?? [], o.refunds?.elements ?? []);
  let contact: CloverContact | null = null;
  const cid = o.customers?.elements?.[0]?.id;
  if (cid) {
    const cu = (await cloverGet(conn, `/v3/merchants/${conn.merchantId}/customers/${cid}?expand=phoneNumbers,emailAddresses`)) as {
      firstName?: string;
      lastName?: string;
      phoneNumbers?: List<{ phoneNumber?: string }>;
      emailAddresses?: List<{ emailAddress?: string }>;
    };
    contact = {
      name: [cu.firstName, cu.lastName].filter(Boolean).join(" ").trim() || null,
      phone: cu.phoneNumbers?.elements?.find((p) => p.phoneNumber)?.phoneNumber ?? null,
      email: cu.emailAddresses?.elements?.find((e) => e.emailAddress)?.emailAddress ?? null,
    };
  }
  return applyCloverOrder({ conn, cloverOrderId, earnableCents: earnable, contact });
}

/** Handle the changes from one webhook call. Orders and payments update points; the rest is ignored. */
export async function handleCloverEvents(events: CloverEvent[]) {
  const byMerchant = new Map<string, Connection | null>();
  const done = new Set<string>();
  let failed = 0;
  for (const e of events) {
    if (e.type === "DELETE" || (e.kind !== "O" && e.kind !== "P")) continue;
    if (!byMerchant.has(e.merchantId)) {
      const [conn] = await db.select().from(schema.cloverConnections).where(eq(schema.cloverConnections.merchantId, e.merchantId));
      byMerchant.set(e.merchantId, conn && (await orgHasAccess(conn.orgId)) ? conn : null);
    }
    const conn = byMerchant.get(e.merchantId);
    if (!conn) continue;
    try {
      let orderId = e.id;
      if (e.kind === "P") {
        const p = (await cloverGet(conn, `/v3/merchants/${conn.merchantId}/payments/${e.id}`)) as { order?: { id?: string } };
        if (!p.order?.id) continue;
        orderId = p.order.id;
      }
      if (done.has(`${conn.merchantId}:${orderId}`)) continue;
      done.add(`${conn.merchantId}:${orderId}`);
      await syncCloverOrder(conn, orderId);
      await db
        .update(schema.cloverConnections)
        .set({ lastEventAt: sql`now()`, lastError: null })
        .where(eq(schema.cloverConnections.id, conn.id));
    } catch (err) {
      failed++;
      const msg = err instanceof Error ? err.message : String(err);
      console.error("[clover] event failed", e.merchantId, `${e.kind}:${e.id}`, msg);
      await db
        .update(schema.cloverConnections)
        .set({ lastError: msg.slice(0, 300) })
        .where(eq(schema.cloverConnections.id, conn.id))
        .catch(() => {});
    }
  }
  return { failed };
}

const ITEMS_PER_PAGE = 200;
const MAX_ITEMS = 5000;

/** Every item in a location's Clover inventory, with its categories and modifiers. Needs Clover's "Read inventory" permission. */
export async function fetchCloverItems(conn: Connection): Promise<CloverItem[]> {
  const c = cloverConfig();
  if (!c) throw new Error("Clover isn't set up on this platform yet");
  // One token for all pages: refresh tokens only work once, and `conn` would still hold the old one.
  const token = await accessToken(conn);
  const items: CloverItem[] = [];
  for (let offset = 0; offset < MAX_ITEMS; offset += ITEMS_PER_PAGE) {
    const page = (await cloverGetWith(
      c.api,
      token,
      `/v3/merchants/${conn.merchantId}/items?expand=categories,modifierGroups.modifiers&limit=${ITEMS_PER_PAGE}&offset=${offset}`,
    )) as { elements?: CloverItem[] };
    const got = page.elements ?? [];
    items.push(...got);
    if (got.length < ITEMS_PER_PAGE) return items;
  }
  throw new Error(`That Clover account has more than ${MAX_ITEMS.toLocaleString("en-US")} items, which is too many to import`);
}

export async function getCloverConnections(orgId: string) {
  return db.select().from(schema.cloverConnections).where(eq(schema.cloverConnections.orgId, orgId));
}

/** Clover sales counted so far for a business (for the integrations page). */
export async function cloverStats(orgId: string) {
  const [r] = await db
    .select({
      orders: sql<number>`count(*)::int`,
      withCustomer: sql<number>`count(${schema.cloverOrders.customerId})::int`,
      points: sql<number>`coalesce(sum(${schema.cloverOrders.pointsAwarded}), 0)::int`,
    })
    .from(schema.cloverOrders)
    .where(eq(schema.cloverOrders.orgId, orgId));
  return r ?? { orders: 0, withCustomer: 0, points: 0 };
}

// ---------- Card scans from the LoyaltyGeeks app on Clover devices ----------

async function scanPost(api: string, token: string, path: string, body: unknown): Promise<unknown> {
  const res = await fetch(`${api}${path}`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Clover POST ${path.split("?")[0]} failed (${res.status})`);
  return res.json();
}

export class ScanError extends Error {
  constructor(
    readonly code: "not_set_up" | "unauthorized" | "not_connected" | "not_a_card" | "unknown_card",
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

type CloverCustomer = { id: string };

/** The Clover customer for this member: found by phone or email, else created. */
async function ensureCloverCustomer(
  api: string,
  token: string,
  merchantId: string,
  c: { name: string | null; phone: string | null; email: string | null; member: string },
): Promise<string> {
  const base = `/v3/merchants/${merchantId}/customers`;
  for (const [field, value] of [
    ["phoneNumber", c.phone],
    ["emailAddress", c.email],
  ] as const) {
    if (!value) continue;
    const found = (await cloverGetWith(api, token, `${base}?filter=${field}%3D${encodeURIComponent(value)}&limit=1`)) as List<CloverCustomer>;
    const id = found.elements?.[0]?.id;
    if (id) return id;
  }
  const [first, ...rest] = (c.name ?? "").trim().split(/\s+/);
  const created = (await scanPost(api, token, base, {
    firstName: first || "Member",
    lastName: rest.join(" ") || c.member,
    ...(c.phone && { phoneNumbers: [{ phoneNumber: c.phone }] }),
    ...(c.email && { emailAddresses: [{ emailAddress: c.email }] }),
  })) as CloverCustomer;
  return created.id;
}

/**
 * A card was scanned on a Clover device. The device sends its own Clover token for the
 * merchant, which proves the call comes from our app on that merchant's device. We find the
 * member and, when a sale is open, attach them to the Clover order so the usual webhook
 * gives the points.
 */
export async function handleCloverScan(input: { merchantId: string; token: string; code: string; orderId?: string | null }) {
  const c = cloverConfig();
  if (!c) throw new ScanError("not_set_up", "Clover isn't set up on this platform yet", 503);
  if (!/^[A-Z0-9]{6,20}$/i.test(input.merchantId) || !input.token) throw new ScanError("unauthorized", "Not signed in", 401);
  if (input.orderId && !/^[A-Z0-9]{6,20}$/i.test(input.orderId)) throw new ScanError("unauthorized", "Bad order", 400);

  const scan = parseCardScan(input.code);
  if (!scan) throw new ScanError("not_a_card", "Not a LoyaltyGeeks card", 404);

  try {
    await cloverGetWith(c.api, input.token, `/v3/merchants/${input.merchantId}`);
  } catch {
    throw new ScanError("unauthorized", "Clover didn't accept this device's sign-in", 401);
  }
  const [conn] = await db.select().from(schema.cloverConnections).where(eq(schema.cloverConnections.merchantId, input.merchantId));
  if (!conn || !(await orgHasAccess(conn.orgId))) {
    throw new ScanError("not_connected", "This Clover account isn't connected to LoyaltyGeeks yet", 409);
  }

  let customerId: string | null = null;
  if (scan.kind === "customer") {
    customerId = scan.id;
  } else {
    customerId = await findCustomerByMember(conn.orgId, scan.member);
  }
  const [customer] = customerId
    ? await db
        .select()
        .from(schema.customers)
        .where(and(eq(schema.customers.id, customerId), eq(schema.customers.orgId, conn.orgId)))
    : [];
  // A member number can look like a short product barcode, so stay quiet when it isn't ours.
  if (!customer) throw new ScanError(scan.kind === "member" ? "not_a_card" : "unknown_card", "Card not found for this business", 404);

  let attached = false;
  if (input.orderId) {
    const cloverCustomerId = await ensureCloverCustomer(c.api, input.token, input.merchantId, {
      name: customer.name,
      phone: customer.phone,
      email: customer.email,
      member: memberNumber(customer.id),
    });
    await scanPost(c.api, input.token, `/v3/merchants/${input.merchantId}/orders/${input.orderId}`, {
      customers: [{ id: cloverCustomerId }],
    });
    attached = true;
    // Remember who was scanned, so members without a phone or email still get the points.
    await db
      .insert(schema.cloverOrders)
      .values({ orgId: conn.orgId, locationId: conn.locationId, merchantId: conn.merchantId, cloverOrderId: input.orderId, customerId: customer.id })
      .onConflictDoUpdate({
        target: [schema.cloverOrders.merchantId, schema.cloverOrders.cloverOrderId],
        set: { customerId: customer.id, updatedAt: sql`now()` },
        // Points already given to someone else move on the next sync, by phone/email.
        where: sql`${schema.cloverOrders.pointsAwarded} = 0`,
      });
    // Already paid? Give the points now instead of waiting for the webhook.
    await syncCloverOrder(conn, input.orderId).catch((err) => console.error("[clover] scan sync failed", err));
  }

  const [fresh] = await db.select({ points: schema.customers.pointsBalance }).from(schema.customers).where(eq(schema.customers.id, customer.id));
  return {
    customer: { id: customer.id, name: customer.name, points: fresh?.points ?? customer.pointsBalance },
    attached,
  };
}
