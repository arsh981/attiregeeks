"use server";

import { and, eq, or } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireAuth } from "@/lib/auth";
import { back, bool, cents, errMsg, int, optStr, str } from "@/lib/forms";
import { formatMoney, normalizeEmail, normalizePhone } from "@/lib/loyalty";
import { actorFor } from "@/server/desk";
import { addStoreCredit, approveSale, cancelGiftCard, declineSale, sellGiftCard, takeBackPoints } from "@/server/staff";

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

/** Points security: proof of sale, and which sales wait for a manager. */
export async function savePointsSecurity(fd: FormData) {
  const auth = await requireAuth("owner");
  try {
    const over = cents(fd, "approvalOver");
    const perDay = int(fd, "maxSalesPerDay") ?? 0;
    if (over != null && (over < 0 || over > 10_000_000)) throw new Error("The approval amount must be between 0 and 100,000");
    if (str(fd, "approvalOver") && over == null) throw new Error("Enter the approval amount as a number, like 100");
    if (perDay < 0 || perDay > 100) throw new Error("Sales per customer a day must be between 0 and 100");
    await db
      .update(schema.organizations)
      .set({ requireSaleProof: bool(fd, "requireSaleProof"), approvalOverCents: over, maxSalesPerDay: perDay })
      .where(eq(schema.organizations.id, auth.org.id));
  } catch (e) {
    back("/dashboard/program", errMsg(e), "error");
  }
  back("/dashboard/program", "Points security saved");
}

const decider = async () => {
  const auth = await requireAuth("manager");
  return { orgId: auth.org.id, userId: auth.user.id, locationScope: auth.locationScope };
};
const activityPage = (fd: FormData) => (str(fd, "from").startsWith("/dashboard/activity") ? str(fd, "from") : "/dashboard/activity");

export async function approveHeldSale(fd: FormData) {
  const by = await decider();
  let msg = "";
  try {
    const points = await approveSale(by, str(fd, "id"));
    msg = `Approved. ${points.toLocaleString("en-US")} points are on the card`;
  } catch (e) {
    back(activityPage(fd), errMsg(e), "error");
  }
  back(activityPage(fd), msg);
}

export async function declineHeldSale(fd: FormData) {
  const by = await decider();
  try {
    await declineSale(by, str(fd, "id"));
  } catch (e) {
    back(activityPage(fd), errMsg(e), "error");
  }
  back(activityPage(fd), "Declined. No points were added");
}

export async function takeBack(fd: FormData) {
  const by = await decider();
  let msg = "";
  try {
    const taken = await takeBackPoints(by, str(fd, "id"));
    msg = `${taken.toLocaleString("en-US")} points taken back`;
  } catch (e) {
    back(activityPage(fd), errMsg(e), "error");
  }
  back(activityPage(fd), msg);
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
