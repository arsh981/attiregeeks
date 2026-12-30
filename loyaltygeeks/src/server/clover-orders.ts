import "server-only";
import { and, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { cloverOrderBody, dueOnClover, ourOrderNumber } from "@/lib/clover-order";
import { formatMoney } from "@/lib/loyalty";
import { CloverApiError, cloverSend, cloverGet, type Connection } from "./clover";

/**
 * Puts online orders on the location's own Clover and asks Clover to print them. The dashboard stays
 * the place where orders are managed; Clover gets a copy. Needs Clover's "Write orders" permission.
 */

const S = schema.cloverSentOrders;

const why = (e: unknown) =>
  e instanceof CloverApiError && (e.status === 401 || e.status === 403)
    ? "Clover doesn't let LoyaltyGeeks add orders yet. Uninstall LoyaltyGeeks in Clover, install it again, then connect Clover again"
    : e instanceof Error
      ? e.message
      : "Something went wrong";

const save = (orderId: string, values: Partial<typeof S.$inferInsert>) =>
  db.update(S).set({ ...values, updatedAt: sql`now()` }).where(eq(S.orderId, orderId));

async function load(orderId: string) {
  const [row] = await db
    .select({ order: schema.orders, loc: schema.locations, org: schema.organizations, phone: schema.customers.phone, conn: schema.cloverConnections })
    .from(schema.orders)
    .innerJoin(schema.locations, eq(schema.locations.id, schema.orders.locationId))
    .innerJoin(schema.organizations, eq(schema.organizations.id, schema.orders.orgId))
    .leftJoin(schema.customers, eq(schema.customers.id, schema.orders.customerId))
    .leftJoin(schema.cloverConnections, eq(schema.cloverConnections.locationId, schema.orders.locationId))
    .where(eq(schema.orders.id, orderId));
  return row;
}

async function print(conn: Connection, orderId: string, cloverOrderId: string): Promise<boolean> {
  try {
    await cloverSend(conn, "POST", `/v3/merchants/${conn.merchantId}/print_event`, { orderRef: { id: cloverOrderId } });
    await save(orderId, { printed: true, error: null });
    return true;
  } catch (e) {
    await save(orderId, { printed: false, error: `It's on Clover, but didn't print: ${why(e)}`.slice(0, 500) });
    return false;
  }
}

/**
 * Send one online order to its location's Clover and print it. Never sends an order twice: when Clover
 * didn't answer it's marked "unsure", and only `force` (staff looked and it isn't there) sends it again.
 * For an order that's already there it only prints again. Returns a line for the staff, or null when
 * there was nothing to do.
 */
export async function sendOrderToClover(orderId: string, opts: { staff?: boolean } = {}): Promise<string | null> {
  const row = await load(orderId);
  if (!row) return null;
  const { order, loc, org, conn } = row;
  if (!conn || !loc.ordersToClover || order.channel !== "online") return null;
  // Card orders wait until they're paid, and finished ones aren't made any more.
  if (order.paymentStatus === "pending" || order.status === "cancelled" || order.status === "completed") return null;

  let [claimed] = await db.insert(S).values({ orderId, merchantId: conn.merchantId }).onConflictDoNothing().returning();
  if (!claimed && opts.staff) {
    const [sent] = await db.select().from(S).where(eq(S.orderId, orderId));
    if (sent?.status === "sent" && sent.cloverOrderId && sent.merchantId === conn.merchantId) {
      return (await print(conn, orderId, sent.cloverOrderId)) ? "Sent to the Clover printer again" : "Clover didn't print it. See the order for the reason";
    }
    // Only one press gets through. One that hung (server stopped halfway) can be picked up after 2 minutes.
    [claimed] = await db
      .update(S)
      .set({ status: "sending", merchantId: conn.merchantId, cloverOrderId: null, printed: false, error: null, updatedAt: sql`now()` })
      .where(and(eq(S.orderId, orderId), or(inArray(S.status, ["failed", "unsure"]), and(eq(S.status, "sending"), lt(S.updatedAt, sql`now() - interval '2 minutes'`)))))
      .returning();
  }
  if (!claimed) return null;

  const items = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId));
  let made: { id?: string | null; total?: number };
  try {
    made = (await cloverSend(
      conn,
      "POST",
      `/v3/merchants/${conn.merchantId}/atomic_order/orders`,
      cloverOrderBody(order, items, row.phone, org.currency),
    )) as typeof made;
    if (!made?.id) throw new Error("Clover didn't confirm the order");
  } catch (e) {
    // Clover said no: it isn't there. Anything else (time-out, server error) might have gone through.
    const no = e instanceof CloverApiError && e.status < 500;
    const error = no ? why(e) : "Clover didn't answer. Look for this order on Clover before you send it again";
    console.error(`[clover] order ${order.number} not sent: ${e instanceof Error ? e.message : e}`);
    const [now] = await db
      .update(S)
      .set({ status: no ? "failed" : "unsure", error, updatedAt: sql`now()` })
      .where(and(eq(S.orderId, orderId), isNull(S.cloverOrderId)))
      .returning();
    if (now) return `Not sent to Clover: ${error}`;
    // Clover's webhook already told us that it arrived, so carry on with that one.
    const [there] = await db.select({ id: S.cloverOrderId }).from(S).where(eq(S.orderId, orderId));
    made = { id: there?.id };
  }
  if (!made.id) return null;
  await save(orderId, { status: "sent", cloverOrderId: made.id });

  // Cancelled while we were sending it.
  const [now] = await db.select({ status: schema.orders.status }).from(schema.orders).where(eq(schema.orders.id, orderId));
  if (now?.status === "cancelled") return cancelOnClover(orderId);

  const printed = await print(conn, orderId, made.id);
  const due = dueOnClover(order);
  if (typeof made.total === "number" && made.total !== due) {
    const error = `Clover shows ${formatMoney(made.total, org.currency)} for this order, but the customer owes ${formatMoney(due, org.currency)}`;
    await save(orderId, { error });
    return `Sent to Clover. ${error}`;
  }
  return printed ? "Sent to Clover" : "Sent to Clover, but it didn't print";
}

/** Take a cancelled order off Clover. Returns a line for the staff, or null when it wasn't there. */
export async function cancelOnClover(orderId: string): Promise<string | null> {
  const [sent] = await db.select().from(S).where(eq(S.orderId, orderId));
  if (!sent || sent.status === "failed" || sent.status === "removed") return null;
  const byHand = "It may still be on Clover, so remove it there too";
  if (!sent.cloverOrderId) return byHand;
  try {
    const [conn] = await db.select().from(schema.cloverConnections).where(eq(schema.cloverConnections.merchantId, sent.merchantId));
    if (!conn) return byHand;
    const path = `/v3/merchants/${conn.merchantId}/orders/${sent.cloverOrderId}`;
    const o = (await cloverGet(conn, `${path}?expand=payments`)) as { payments?: { elements?: unknown[] } };
    if (o.payments?.elements?.length) return "It was paid on Clover, so refund it there";
    await cloverSend(conn, "DELETE", path);
    await save(orderId, { status: "removed", error: null });
    return "It was taken off Clover too";
  } catch (e) {
    if (e instanceof CloverApiError && e.status === 404) {
      await save(orderId, { status: "removed", error: null });
      return null;
    }
    console.error(`[clover] couldn't remove order ${sent.cloverOrderId}: ${e instanceof Error ? e.message : e}`);
    return byHand;
  }
}

/**
 * Is this Clover order one that we put there? Its sale and points are already on the online order.
 * The webhook can arrive before Clover has answered us, so the marks on the order count too.
 */
export async function isOurCloverOrder(
  conn: Pick<Connection, "merchantId" | "locationId">,
  cloverOrderId: string,
  o: { externalReferenceId?: string | null; note?: string | null },
): Promise<boolean> {
  const [known] = await db
    .select({ id: S.orderId })
    .from(S)
    .where(and(eq(S.merchantId, conn.merchantId), eq(S.cloverOrderId, cloverOrderId)));
  if (known) return true;
  const number = ourOrderNumber(o);
  if (number == null) return false;
  const [row] = await db
    .select({ id: S.orderId, status: S.status })
    .from(S)
    .innerJoin(schema.orders, eq(schema.orders.id, S.orderId))
    .where(and(eq(S.merchantId, conn.merchantId), eq(schema.orders.number, number), eq(schema.orders.locationId, conn.locationId)));
  if (!row) return false;
  // Clover hasn't answered us (yet), but here it is.
  await db
    .update(S)
    .set({ cloverOrderId, ...(row.status === "unsure" && { status: "sent", error: "It's on Clover, but may not have printed" }) })
    .where(and(eq(S.orderId, row.id), isNull(S.cloverOrderId)));
  return true;
}
