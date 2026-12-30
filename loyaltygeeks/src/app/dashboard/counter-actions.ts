"use server";

import { and, eq, or } from "drizzle-orm";
import { db, schema } from "@/db";
import { assertLocationAccess, requireAuth, type AuthContext } from "@/lib/auth";
import { back, bool, cents, errMsg, int, optStr, str } from "@/lib/forms";
import { formatMoney, normalizeEmail, normalizePhone } from "@/lib/loyalty";
import { getLocations } from "@/server/queries";
import { addStoreCredit, cancelGiftCard, sellGiftCard, takeBackPoints, takenBackMessage, type Actor } from "@/server/staff";

/** Gift cards and credit from the dashboard count against the chosen location. */
async function actorFor(auth: AuthContext, fd: FormData): Promise<Actor> {
  const locations = await getLocations(auth);
  const locationId = str(fd, "locationId") || auth.locationScope || locations[0]?.id;
  if (!locationId || !locations.some((l) => l.id === locationId)) throw new Error("Pick a location");
  assertLocationAccess(auth, locationId);
  return { orgId: auth.org.id, userId: auth.user.id, locationId, currency: auth.org.currency };
}

async function findCustomer(orgId: string, q: string) {
  if (!q) return null;
  const phone = q.includes("@") ? null : normalizePhone(q);
  const email = q.includes("@") ? normalizeEmail(q) : null;
  const m = [];
  if (phone) m.push(eq(schema.customers.phone, phone));
  if (email) m.push(eq(schema.customers.email, email));
  if (!m.length) return null;
  const [c] = await db
    .select({ id: schema.customers.id })
    .from(schema.customers)
    .where(and(eq(schema.customers.orgId, orgId), or(...m)))
    .limit(1);
  return c ?? null;
}

const PAGE = "/dashboard/gift-cards";

export async function issueGiftCard(fd: FormData) {
  const auth = await requireAuth("manager");
  let msg = "";
  try {
    const actor = await actorFor(auth, fd);
    const q = str(fd, "customer");
    const customer = q ? await findCustomer(auth.org.id, q) : null;
    if (q && !customer) throw new Error("No customer with that phone or email. Leave it blank to issue an unlinked card");
    const card = await sellGiftCard(actor, { amountCents: cents(fd, "amount"), customerId: customer?.id });
    msg = `Gift card ${card.code} issued for ${formatMoney(card.initialCents, auth.org.currency)}`;
  } catch (e) {
    back(PAGE, errMsg(e), "error");
  }
  back(PAGE, msg);
}

export async function cancelGift(fd: FormData) {
  const auth = await requireAuth("owner");
  await cancelGiftCard(auth.org.id, str(fd, "id"));
  back(PAGE, "Gift card cancelled. Its balance can no longer be spent");
}

export async function giveCredit(fd: FormData) {
  const auth = await requireAuth("manager");
  const from = str(fd, "from").startsWith("/dashboard/") ? str(fd, "from") : PAGE;
  let msg = "";
  try {
    const actor = await actorFor(auth, fd);
    const id = str(fd, "customerId") || (await findCustomer(auth.org.id, str(fd, "customer")))?.id;
    if (!id) throw new Error("No customer with that phone or email");
    const bal = await addStoreCredit(actor, { customerId: id, amountCents: cents(fd, "amount"), note: optStr(fd, "note") });
    msg = `Store credit added. New balance ${formatMoney(bal, auth.org.currency)}`;
  } catch (e) {
    back(from, errMsg(e), "error");
  }
  back(from, msg);
}

/** Managers undo a purchase or check-in added by mistake (Staff activity and the customer page). */
export async function takeBack(fd: FormData) {
  const auth = await requireAuth("manager");
  const from = /^\/dashboard\/(activity|customers)\b/.test(str(fd, "from")) ? str(fd, "from") : "/dashboard/activity";
  let msg = "";
  try {
    const what = str(fd, "orderId") ? { orderId: str(fd, "orderId") } : { actionId: str(fd, "actionId") };
    msg = takenBackMessage(await takeBackPoints({ orgId: auth.org.id, userId: auth.user.id, locationScope: auth.locationScope }, what));
  } catch (e) {
    back(from, errMsg(e), "error");
  }
  back(from, msg);
}

/** Counter settings: visit check-in points, receipt photos and the review prompt. */
export async function saveCounterSettings(fd: FormData) {
  const auth = await requireAuth("owner");
  try {
    const visitPoints = int(fd, "visitPoints") ?? 0;
    const cooldown = int(fd, "visitCooldownHours") ?? 0;
    if (visitPoints < 0 || visitPoints > 100000) throw new Error("Visit points must be between 0 and 100,000");
    if (cooldown < 0 || cooldown > 24 * 30) throw new Error("Time between check-ins must be between 0 and 720 hours");
    await db
      .update(schema.organizations)
      .set({
        visitPoints,
        visitCooldownHours: cooldown,
        requireReceiptPhoto: bool(fd, "requireReceiptPhoto"),
        scannerReviewPrompt: bool(fd, "scannerReviewPrompt"),
      })
      .where(eq(schema.organizations.id, auth.org.id));
  } catch (e) {
    back("/dashboard/program", errMsg(e), "error");
  }
  back("/dashboard/program", "Counter settings saved");
}
