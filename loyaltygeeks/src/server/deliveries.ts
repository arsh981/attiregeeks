import "server-only";
import { and, eq, inArray, lt, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import {
  BOOKABLE,
  COURIERS,
  inOwnArea,
  MOVING,
  type ApiCourier,
  type DeliverySettings,
  type DeliveryStatus,
  type DropoffAddress,
} from "@/lib/delivery";
import { formatMoney, normalizePhone } from "@/lib/loyalty";
import { book, cancelBooking, CourierError, getBooking, getQuote, toAccount, type Account, type Booking, type Job, type Quote } from "./couriers";
import { setOrderStatus } from "./orders";
import { canTakeCardPayments } from "./payments";

type Org = typeof schema.organizations.$inferSelect;
type Loc = typeof schema.locations.$inferSelect;
type Connected = Account & { test: boolean };

const D = schema.deliveries;

const C = schema.courierConnections;

/** Which couriers each of these locations has connected (never the keys). */
export async function getCourierConnections(locationIds: string[]) {
  if (!locationIds.length) return [];
  return db
    .select({ locationId: C.locationId, courier: C.courier, test: C.test })
    .from(C)
    .where(inArray(C.locationId, locationIds));
}

/** This location's own courier accounts that these settings may use. Never another location's: its owner would get the bill. */
async function accounts(locationId: string, courier: DeliverySettings["courier"]): Promise<Connected[]> {
  if (courier === "own") return [];
  const rows = await db.select().from(C).where(eq(C.locationId, locationId));
  return rows
    .filter((r) => courier === "cheapest" || r.courier === courier)
    .map((r) => ({ ...toAccount(r.courier as ApiCourier, r.keys), test: r.test }));
}

/**
 * Can this location's customers choose delivery? "test" = only with test courier keys, where no real
 * driver would come, so it's shown to the business's own team only.
 */
export async function deliveryOffered(org: Org, loc: Loc): Promise<"yes" | "test" | "no"> {
  const s = loc.delivery;
  // Drivers can't take payment at the door, so delivery needs online card payments.
  if (!s?.enabled || !canTakeCardPayments(org)) return "no";
  if (s.courier === "own") return s.postcodes.length ? "yes" : "no";
  const usable = (await getCourierConnections([loc.id])).filter((c) => s.courier === "cheapest" || c.courier === s.courier);
  if (!usable.length) return "no";
  return usable.some((c) => c.test) ? "test" : "yes";
}

function makeJob(org: Org, loc: Loc, s: DeliverySettings, p: Omit<Job, "pickup" | "pickupName" | "pickupPhone" | "readyAt">): Job {
  const pickupPhone = normalizePhone(loc.phone);
  if (!pickupPhone) throw new CourierError("This location needs a phone number for drivers. Add it on the Locations page.", true);
  return { ...p, pickup: s.address, pickupName: `${org.name} ${loc.name}`, pickupPhone, readyAt: new Date(Date.now() + s.prepMinutes * 60_000) };
}

/** Ask each courier for a price, cheapest first. `problems` says why the others can't. */
async function quotes(list: Connected[], job: Job) {
  const results = await Promise.allSettled(list.map(async (account) => ({ account, quote: await getQuote(account, job) })));
  const ok: { account: Connected; quote: Quote }[] = [];
  const problems: string[] = [];
  for (const r of results) {
    if (r.status === "fulfilled") ok.push(r.value);
    else problems.push(r.reason instanceof Error ? r.reason.message : "Unknown problem");
  }
  ok.sort((a, b) => a.quote.costCents - b.quote.costCents);
  return { ok, problems };
}

/** What delivery to this address costs the customer. Throws a message meant for the customer. */
export async function customerQuote(org: Org, loc: Loc, address: DropoffAddress, orderValueCents: number) {
  const s = loc.delivery;
  if (!s?.enabled) throw new Error("This location doesn't deliver right now");
  if (s.courier === "own") {
    if (!inOwnArea(s.postcodes, address)) throw new Error("That address is outside our delivery area. You can still order for pickup");
    return { feeCents: s.feeCents ?? 0, etaMinutes: null };
  }
  const job = makeJob(org, loc, s, { ref: `quote-${crypto.randomUUID()}`, dropoff: address, orderValueCents, tipCents: 0, items: [] });
  const { ok, problems } = await quotes(await accounts(loc.id, s.courier), job);
  const best = ok[0];
  if (!best) {
    console.warn(`[delivery] no quote for location ${loc.id}: ${problems.join(" | ")}`);
    throw new Error("We can't get a driver to that address right now. Check the address, or order for pickup");
  }
  if (s.feeCents != null) return { feeCents: s.feeCents, etaMinutes: best.quote.etaMinutes };
  if (best.quote.currency && best.quote.currency !== org.currency) {
    console.warn(`[delivery] location ${loc.id}: courier prices in ${best.quote.currency}, store in ${org.currency}`);
    throw new Error("Delivery isn't available right now. You can still order for pickup");
  }
  return { feeCents: best.quote.costCents, etaMinutes: best.quote.etaMinutes };
}

async function load(orgId: string, orderId: string) {
  const [row] = await db
    .select({ delivery: D, order: schema.orders, org: schema.organizations, loc: schema.locations })
    .from(D)
    .innerJoin(schema.orders, eq(schema.orders.id, D.orderId))
    .innerJoin(schema.organizations, eq(schema.organizations.id, D.orgId))
    .innerJoin(schema.locations, eq(schema.locations.id, schema.orders.locationId))
    .where(and(eq(D.orderId, orderId), eq(D.orgId, orgId)));
  return row;
}

async function update(orderId: string, values: Partial<typeof D.$inferInsert>) {
  await db.update(D).set({ ...values, updatedAt: sql`now()` }).where(eq(D.orderId, orderId));
}

const refFor = (orderId: string, attempt: number) => `${orderId}-${attempt}`;

const bookingValues = (b: Booking) => ({
  externalId: b.externalId,
  trackingUrl: b.trackingUrl,
  driverName: b.driverName,
  driverPhone: b.driverPhone,
  ...(b.costCents != null && { costCents: b.costCents }),
});

/**
 * Get a driver for a delivery order: the cheapest or chosen courier, or the store's own (`own`).
 * Returns a line for the staff, or null when there's nothing to book (pickup order, or already booked).
 */
export async function bookDriver(orgId: string, orderId: string, own = false): Promise<string | null> {
  const row = await load(orgId, orderId);
  if (!row) return null;
  const { order, org, loc } = row;
  if (order.paymentStatus !== "paid") throw new Error("This order isn't paid, so no driver was booked");
  if (order.status === "cancelled" || order.status === "completed") throw new Error("This order is already finished");

  // Only one press gets through. A booking that hung (server stopped halfway) can be picked up again after 2 minutes.
  const claim = await db.transaction(async (tx) => {
    const [d] = await tx.select().from(D).where(eq(D.orderId, orderId)).for("update");
    const hung = d.status === "booking" && d.updatedAt.getTime() < Date.now() - 120_000;
    if (!hung && !BOOKABLE.includes(d.status as DeliveryStatus)) return null;
    // After the courier cancelled, the next booking is a new one. Otherwise it's the same one tried again.
    const fresh = d.status === "cancelled" || d.status === "returned";
    const attempt = d.attempt + (fresh ? 1 : 0);
    await tx
      .update(D)
      .set({
        status: "booking",
        attempt,
        error: null,
        updatedAt: sql`now()`,
        ...(fresh && { courier: null, externalId: null, costCents: null, trackingUrl: null, driverName: null, driverPhone: null }),
      })
      .where(eq(D.orderId, orderId));
    return { attempt, unsure: (hung || d.status === "unsure") && d.courier ? (d.courier as ApiCourier) : null, d };
  });
  if (!claim) return null;

  const settings = loc.delivery;
  if (own || !settings || settings.courier === "own") {
    await update(orderId, { status: "booked", courier: "own", externalId: null, trackingUrl: null, driverName: null, driverPhone: null, costCents: null });
    return claim.unsure
      ? `Marked for your own driver. Check your ${COURIERS[claim.unsure]} account in case a driver was booked there too`
      : "Marked for your own driver";
  }

  const ref = refFor(orderId, claim.attempt);
  const booked = async (a: Account, b: Booking) => {
    await update(orderId, { ...bookingValues(b), courier: a.courier, status: b.status ?? "booked", checkedAt: new Date() });
    if (b.live === false) {
      await db
        .update(C)
        .set({ test: true })
        .where(and(eq(C.locationId, loc.id), eq(C.courier, a.courier)));
      return `Test driver booked with ${COURIERS[a.courier]}. These are test keys, so nobody will really come`;
    }
    return `${COURIERS[a.courier]} is sending a driver${b.costCents != null ? ` (${formatMoney(b.costCents, org.currency)})` : ""}`;
  };
  const fail = async (error: string, status: "failed" | "unsure" = "failed") => {
    await update(orderId, { status, error });
    return `No driver yet: ${error}`;
  };

  try {
    let list = await accounts(loc.id, settings.courier);
    if (claim.unsure) {
      // The last try may have gone through. Look before booking, and stay with that courier.
      const all = await accounts(loc.id, "cheapest");
      list = all.filter((a) => a.courier === claim.unsure);
      const dd = list.find((a) => a.courier === "doordash");
      if (dd) {
        const found = await getBooking(dd, ref).catch((e) => {
          if (e instanceof CourierError && e.status === 404) return null;
          throw e;
        });
        if (found?.status) return await booked(dd, found);
      }
      // Uber returns the same delivery when it's asked again with the same reference.
    }
    if (!list.length) return await fail("Connect Uber or DoorDash for this location on the Delivery page, or use your own driver");

    const items = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId));
    const { d } = claim;
    const job = makeJob(org, loc, settings, {
      ref,
      dropoff: d.address,
      contactName: d.contactName,
      contactPhone: d.contactPhone,
      orderValueCents: order.subtotalCents,
      tipCents: order.tipCents,
      items: items.map((i) => ({ name: i.choices ? `${i.name} (${i.choices})` : i.name, quantity: i.quantity })),
    });
    const { ok, problems } = await quotes(list, job);
    for (const { account, quote } of ok) {
      // Remember who we asked before asking, in case we never hear back.
      await update(orderId, { courier: account.courier });
      try {
        return await booked(account, await book(account, job, quote));
      } catch (e) {
        if (!(e instanceof CourierError) || !e.sure) {
          return await fail(`${COURIERS[account.courier]} didn't confirm. Press Try again: it won't book twice`, "unsure");
        }
        problems.push(e.message);
      }
    }
    return await fail(problems.join(". ").slice(0, 500), claim.unsure ? "unsure" : "failed");
  } catch (e) {
    return await fail(e instanceof Error ? e.message : "Something went wrong", claim.unsure ? "unsure" : "failed");
  }
}

/** Call the driver off after an order is cancelled. Returns a line for the staff, or null when no courier was coming. */
export async function cancelDriver(orgId: string, orderId: string): Promise<string | null> {
  const row = await load(orgId, orderId);
  if (!row) return null;
  const { delivery: d } = row;
  const status = d.status as DeliveryStatus;
  if (!d.courier || d.courier === "own" || !(MOVING.includes(status) || status === "unsure" || status === "booking")) return null;
  const name = COURIERS[d.courier as ApiCourier];
  const byHand = `${name} couldn't call the driver off. Contact ${name}, as its delivery fee may still apply`;
  const ref = d.externalId ?? (d.courier === "doordash" ? refFor(orderId, d.attempt) : null);
  if (!ref) return byHand;
  try {
    const [account] = await accounts(row.loc.id, d.courier as ApiCourier);
    if (!account) return byHand;
    await cancelBooking(account, ref);
    await update(orderId, { status: "cancelled" });
    return `The ${name} driver was called off`;
  } catch (e) {
    console.warn(`[delivery] cancel failed for order ${orderId}: ${(e as Error).message}`);
    return byHand;
  }
}

/** The store's own driver has left. */
export async function markOutForDelivery(orgId: string, orderId: string) {
  const [d] = await db
    .update(D)
    .set({ status: "picked_up", updatedAt: sql`now()` })
    .where(and(eq(D.orderId, orderId), eq(D.orgId, orgId), eq(D.courier, "own"), eq(D.status, "booked")))
    .returning();
  if (!d) throw new Error("This order isn't waiting for your own driver");
}

/**
 * Ask couriers where their drivers are, for deliveries not checked in the last 45 seconds. Called when
 * someone has the order board or an order page open (both refresh themselves), so no webhooks need setting up.
 */
export async function syncDeliveries(where: { orgId: string; orderId?: string }) {
  const due = await db
    .update(D)
    .set({ checkedAt: sql`now()` })
    .where(
      and(
        eq(D.orgId, where.orgId),
        where.orderId ? eq(D.orderId, where.orderId) : undefined,
        inArray(D.status, MOVING),
        inArray(D.courier, ["uber", "doordash"]),
        or(sql`${D.checkedAt} is null`, lt(D.checkedAt, sql`now() - interval '45 seconds'`)),
      ),
    )
    .returning();
  if (!due.length) return;
  const places = await db
    .select({ orderId: schema.orders.id, locationId: schema.orders.locationId })
    .from(schema.orders)
    .where(inArray(schema.orders.id, due.map((d) => d.orderId)));
  const locationOf = new Map(places.map((p) => [p.orderId, p.locationId]));
  // One location with unreadable keys mustn't stop the others.
  const accountsAt = new Map(
    await Promise.all([...new Set(locationOf.values())].map(async (id) => [id, await accounts(id, "cheapest").catch(() => [])] as const)),
  );
  await Promise.allSettled(
    due.map(async (d) => {
      const account = accountsAt.get(locationOf.get(d.orderId)!)?.find((a) => a.courier === d.courier);
      if (!account || !d.externalId) return;
      const b = await getBooking(account, d.externalId).catch((e) => {
        console.warn(`[delivery] status check failed for order ${d.orderId}: ${(e as Error).message}`);
        return null;
      });
      if (!b) return;
      const status = b.status ?? (d.status as DeliveryStatus);
      const problem =
        status === "cancelled" ? `${COURIERS[account.courier]} cancelled the delivery` : status === "returned" ? "The driver couldn't deliver it and is bringing it back" : null;
      // Skip if staff changed or rebooked it while we were asking.
      const [saved] = await db
        .update(D)
        .set({ ...bookingValues(b), status, error: problem, updatedAt: sql`now()` })
        .where(and(eq(D.orderId, d.orderId), eq(D.status, d.status), eq(D.attempt, d.attempt)))
        .returning();
      if (!saved || status !== "delivered") return;
      const [o] = await db.select({ status: schema.orders.status }).from(schema.orders).where(eq(schema.orders.id, d.orderId));
      if (o && !["completed", "cancelled"].includes(o.status)) await setOrderStatus(d.orgId, d.orderId, "completed");
    }),
  );
}
