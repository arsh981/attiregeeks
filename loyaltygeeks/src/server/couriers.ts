import "server-only";
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";
import { courierStatus, type Address, type ApiCourier, type DeliveryStatus, type DropoffAddress } from "@/lib/delivery";

/**
 * Uber Direct and DoorDash Drive: companies whose drivers deliver orders taken on our own pages.
 *   https://developer.uber.com/docs/deliveries
 *   https://developer.doordash.com/docs/drive
 * Each business uses its own account, so the courier bills the business, not LoyaltyGeeks.
 */

export type UberKeys = { customerId: string; clientId: string; clientSecret: string };
export type DoorDashKeys = { developerId: string; keyId: string; signingSecret: string };
export type Account = { courier: "uber"; keys: UberKeys } | { courier: "doordash"; keys: DoorDashKeys };

export type Job = {
  /** Ours, unique per booking. Couriers refuse or repeat a second booking with the same one. */
  ref: string;
  pickup: Address;
  pickupName: string;
  pickupPhone: string;
  dropoff: DropoffAddress;
  contactName?: string;
  contactPhone?: string;
  orderValueCents: number;
  tipCents: number;
  items: { name: string; quantity: number }[];
  readyAt: Date;
};
export type Quote = { id: string; costCents: number; currency: string; etaMinutes: number | null };
export type Booking = {
  externalId: string;
  status: DeliveryStatus | null;
  costCents: number | null;
  trackingUrl: string | null;
  driverName: string | null;
  driverPhone: string | null;
  /** Uber only: false when the keys are test keys. */
  live?: boolean;
};

/** `sure` = the courier definitely turned it down. Otherwise it may have gone through (timeout, server error). */
export class CourierError extends Error {
  constructor(message: string, readonly sure: boolean, readonly status?: number) {
    super(message);
  }
}

// ---------- Stored keys (AES-GCM) ----------

function sealingKey() {
  const secret = process.env.COURIER_KEY_SECRET || process.env.DATABASE_URL;
  if (!secret) throw new Error("No secret to protect courier keys with");
  return createHash("sha256").update(`lg-couriers:${secret}`).digest();
}

export function sealKeys(keys: Account["keys"]): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", sealingKey(), iv);
  const body = Buffer.concat([c.update(JSON.stringify(keys), "utf8"), c.final()]);
  return [iv, c.getAuthTag(), body].map((b) => b.toString("base64url")).join(".");
}

export function openKeys(sealed: string) {
  try {
    const [iv, tag, body] = sealed.split(".").map((s) => Buffer.from(s, "base64url"));
    const d = createDecipheriv("aes-256-gcm", sealingKey(), iv, { authTagLength: 16 });
    d.setAuthTag(tag);
    return JSON.parse(Buffer.concat([d.update(body), d.final()]).toString("utf8"));
  } catch {
    throw new CourierError("The saved courier keys can't be read any more. Enter them again on the Delivery page.", true);
  }
}

// ---------- Requests ----------

type Json = Record<string, unknown>;

async function request(name: string, url: string, init: RequestInit): Promise<Json> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(12_000) });
  } catch {
    throw new CourierError(`${name} didn't answer`, false);
  }
  const body = (await res.json().catch(() => ({}))) as Json;
  if (res.ok) return body;
  const fields = Array.isArray(body.field_errors) ? body.field_errors.map((f: Json) => `${f.field}: ${f.error}`).join("; ") : "";
  const why = [body.message ?? body.error_description ?? body.error, fields].filter(Boolean).join(" ") || `error ${res.status}`;
  throw new CourierError(`${name}: ${String(why).slice(0, 300)}`, res.status < 500 && res.status !== 408, res.status);
}

const text = (v: unknown) => (typeof v === "string" && v ? v : null);
const whole = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : null);
const minutesUntil = (v: unknown) => {
  const t = typeof v === "string" ? Date.parse(v) : NaN;
  return Number.isNaN(t) ? null : Math.max(1, Math.round((t - Date.now()) / 60_000));
};

// ---------- Uber Direct ----------

// Tokens last 30 days and Uber limits how often new ones are made.
const uberTokens = new Map<string, { token: string; until: number }>();

async function uberToken(k: UberKeys) {
  const cacheKey = createHash("sha256").update(`${k.clientId}:${k.clientSecret}`).digest("hex");
  const hit = uberTokens.get(cacheKey);
  if (hit && hit.until > Date.now()) return hit.token;
  const r = await request("Uber", "https://auth.uber.com/oauth/v2/token", {
    method: "POST",
    body: new URLSearchParams({ client_id: k.clientId, client_secret: k.clientSecret, grant_type: "client_credentials", scope: "eats.deliveries" }),
  }).catch((e) => {
    // Nothing was booked if we couldn't even sign in.
    throw new CourierError((e as Error).message, true);
  });
  const token = text(r.access_token);
  if (!token) throw new CourierError("Uber didn't accept the keys", true);
  uberTokens.set(cacheKey, { token, until: Date.now() + (Number(r.expires_in ?? 3600) - 600) * 1000 });
  return token;
}

async function uber(k: UberKeys, method: "GET" | "POST", path: string, body?: Json) {
  return request("Uber", `https://api.uber.com/v1/customers/${encodeURIComponent(k.customerId)}${path}`, {
    method,
    headers: { authorization: `Bearer ${await uberToken(k)}`, "content-type": "application/json" },
    ...(body && { body: JSON.stringify(body) }),
  });
}

/** Uber takes addresses as a JSON string, and wants the same form in the quote and the booking. */
const uberAddress = (a: Address) =>
  JSON.stringify({ street_address: [a.street, a.unit ?? ""], city: a.city, state: a.region, zip_code: a.postalCode, country: a.country });

const uberPlaces = (j: Job) => ({
  pickup_address: uberAddress(j.pickup),
  dropoff_address: uberAddress(j.dropoff),
  pickup_ready_dt: j.readyAt.toISOString(),
  pickup_phone_number: j.pickupPhone,
  ...(j.contactPhone && { dropoff_phone_number: j.contactPhone }),
  manifest_total_value: j.orderValueCents,
});

function uberBooking(d: Json): Booking {
  const driver = (d.courier ?? {}) as Json;
  return {
    externalId: String(d.id),
    status: courierStatus("uber", d.status),
    costCents: whole(d.fee),
    trackingUrl: text(d.tracking_url),
    driverName: text(driver.name),
    driverPhone: text(driver.phone_number),
    live: typeof d.live_mode === "boolean" ? d.live_mode : undefined,
  };
}

// ---------- DoorDash Drive ----------

const b64 = (s: string) => Buffer.from(s).toString("base64url");

export function doorDashJwt(k: DoorDashKeys, now = Math.floor(Date.now() / 1000)) {
  const head = b64(JSON.stringify({ alg: "HS256", typ: "JWT", "dd-ver": "DD-JWT-V1" }));
  const body = b64(JSON.stringify({ aud: "doordash", iss: k.developerId, kid: k.keyId, exp: now + 300, iat: now }));
  const sig = createHmac("sha256", Buffer.from(k.signingSecret, "base64url")).update(`${head}.${body}`).digest("base64url");
  return `${head}.${body}.${sig}`;
}

function doorDash(k: DoorDashKeys, method: "GET" | "POST" | "PUT", path: string, body?: Json) {
  return request("DoorDash", `https://openapi.doordash.com/drive/v2${path}`, {
    method,
    headers: { authorization: `Bearer ${doorDashJwt(k)}`, "content-type": "application/json" },
    ...(body && { body: JSON.stringify(body) }),
  });
}

const fullAddress = (a: Address) => `${a.street}${a.unit ? ` ${a.unit}` : ""}, ${a.city}, ${a.region} ${a.postalCode}, ${a.country}`;

function doorDashJob(j: Job): Json {
  return {
    external_delivery_id: j.ref,
    pickup_address: fullAddress(j.pickup),
    pickup_business_name: j.pickupName,
    pickup_phone_number: j.pickupPhone,
    dropoff_address: fullAddress(j.dropoff),
    dropoff_address_components: {
      street_address: j.dropoff.street,
      ...(j.dropoff.unit && { sub_premise: j.dropoff.unit }),
      city: j.dropoff.city,
      state: j.dropoff.region,
      zip_code: j.dropoff.postalCode,
      country: j.dropoff.country,
    },
    ...(j.contactPhone && { dropoff_phone_number: j.contactPhone }),
    ...(j.contactName && { dropoff_contact_given_name: j.contactName }),
    ...(j.dropoff.instructions && { dropoff_instructions: j.dropoff.instructions }),
    order_value: j.orderValueCents,
    tip: j.tipCents,
    pickup_time: j.readyAt.toISOString(),
    items: j.items.map((i) => ({ name: i.name, quantity: i.quantity })),
  };
}

function doorDashBooking(d: Json): Booking {
  return {
    externalId: String(d.external_delivery_id),
    status: courierStatus("doordash", d.delivery_status),
    costCents: whole(d.fee),
    trackingUrl: text(d.tracking_url),
    driverName: text(d.dasher_name),
    driverPhone: text(d.dasher_dropoff_phone_number),
  };
}

// ---------- What the rest of the app uses ----------

export async function getQuote(a: Account, job: Job): Promise<Quote> {
  const r = a.courier === "uber" ? await uber(a.keys, "POST", "/delivery_quotes", uberPlaces(job)) : await doorDash(a.keys, "POST", "/quotes", doorDashJob(job));
  const costCents = whole(r.fee);
  if (costCents == null) throw new CourierError("The courier didn't give a price", true);
  return {
    id: a.courier === "uber" ? String(r.id) : job.ref,
    costCents,
    currency: String(r.currency_type ?? r.currency ?? "").toLowerCase(),
    etaMinutes: minutesUntil(a.courier === "uber" ? r.dropoff_eta : r.dropoff_time_estimated),
  };
}

/** Send a driver for a quote made with the same job. */
export async function book(a: Account, job: Job, quote: Quote): Promise<Booking> {
  if (a.courier === "doordash") {
    return doorDashBooking(await doorDash(a.keys, "POST", `/quotes/${encodeURIComponent(quote.id)}/accept`, { tip: job.tipCents }));
  }
  return uberBooking(
    await uber(a.keys, "POST", "/deliveries", {
      ...uberPlaces(job),
      quote_id: quote.id,
      idempotency_key: job.ref,
      external_id: job.ref,
      pickup_name: job.pickupName,
      dropoff_name: job.contactName,
      ...(job.dropoff.instructions && { dropoff_notes: job.dropoff.instructions.slice(0, 280) }),
      tip: job.tipCents,
      manifest_items: job.items.map((i) => ({ name: i.name, quantity: i.quantity, size: "small" })),
    }),
  );
}

export async function getBooking(a: Account, externalId: string): Promise<Booking> {
  const path = `/deliveries/${encodeURIComponent(externalId)}`;
  return a.courier === "uber" ? uberBooking(await uber(a.keys, "GET", path)) : doorDashBooking(await doorDash(a.keys, "GET", path));
}

export async function cancelBooking(a: Account, externalId: string) {
  const path = `/deliveries/${encodeURIComponent(externalId)}/cancel`;
  await (a.courier === "uber" ? uber(a.keys, "POST", path, {}) : doorDash(a.keys, "PUT", path, {}));
}

/** Throws unless the courier accepts these keys. */
export async function checkKeys(a: Account) {
  if (a.courier === "uber") uberTokens.clear();
  try {
    // Asking for a delivery that doesn't exist: "not found" means the keys work.
    await getBooking(a, `check-${randomBytes(6).toString("hex")}`);
  } catch (e) {
    const notFound = e instanceof CourierError && (e.status === 404 || (e.status === 400 && a.courier === "uber"));
    if (notFound && !/customer/i.test(e.message)) return;
    throw e;
  }
}

export function toAccount(courier: ApiCourier, sealed: string): Account {
  return { courier, keys: openKeys(sealed) } as Account;
}
