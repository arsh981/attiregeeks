"use server";

import { and, eq, or } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import { destroySession } from "@/lib/auth";
import { back, cents, errMsg, optStr, str } from "@/lib/forms";
import { formatMoney, normalizeEmail, normalizePhone } from "@/lib/loyalty";
import { memberNumberFrom, normalizeGiftCode } from "@/lib/scan";
import {
  addStoreCredit,
  sellGiftCard,
  spendGiftCard,
  spendStoreCredit,
  staffPurchase,
  staffSellVip,
  staffUseBirthday,
  staffUseOffer,
  staffUseStamps,
  staffRedeem,
  staffReviewRequest,
  staffVisit,
  takeBackPoints,
  takenBackMessage,
} from "@/server/staff";
import { shortDate } from "@/server/features";
import { findCustomerByMember } from "@/server/wallet";
import { LOCATION_COOKIE, scannerAuth, scannerContext } from "./auth";

const pts = (n: number) => `${n.toLocaleString("en-US")} point${n === 1 ? "" : "s"}`;

/** Find a customer by phone or email (or a gift card by code) when there's no card to scan. */
export async function lookupCustomer(fd: FormData) {
  const auth = await scannerAuth("/scanner");
  const q = str(fd, "q");
  const member = memberNumberFrom(q);
  if (member) {
    const id = await findCustomerByMember(auth.org.id, member);
    if (id) redirect(`/scanner/c/${id}`);
  }
  if (!q.includes("@") && /[a-z]/i.test(q)) {
    const code = normalizeGiftCode(q);
    if (code) redirect(`/scanner/g/${code}`);
  }
  const phone = q.includes("@") ? null : normalizePhone(q);
  const email = q.includes("@") ? normalizeEmail(q) : null;
  const matchers = [];
  if (phone) matchers.push(eq(schema.customers.phone, phone));
  if (email) matchers.push(eq(schema.customers.email, email));
  if (!matchers.length) back("/scanner", "Enter a phone number, email, member number or gift card code", "error");
  const [c] = await db
    .select({ id: schema.customers.id })
    .from(schema.customers)
    .where(and(eq(schema.customers.orgId, auth.org.id), or(...matchers)))
    .limit(1);
  if (!c) back("/scanner", "No customer with that phone or email", "error");
  redirect(`/scanner/c/${c.id}`);
}

/** Log out on a shared phone, ready for the next person's login. */
export async function scannerLogout() {
  await destroySession();
  redirect(`/login?next=${encodeURIComponent("/scanner")}`);
}

/** Pick which branch this phone is working at. */
export async function chooseLocation(fd: FormData) {
  const { locations } = await scannerContext("/scanner/location");
  const id = str(fd, "locationId");
  const loc = locations.find((l) => l.id === id);
  if (!loc) back("/scanner/location", "Pick one of your locations", "error");
  (await cookies()).set(LOCATION_COOKIE, loc.id, { path: "/", maxAge: 365 * 86400, sameSite: "lax", httpOnly: true });
  const next = str(fd, "next");
  back(next.startsWith("/scanner") ? next : "/scanner", `Working at ${loc.name}`);
}

/** Staff add a purchase: points for the amount (plus any tier bonus), with an optional receipt photo. Then back to scanning. */
export async function addPurchase(fd: FormData) {
  const id = str(fd, "id");
  const here = `/scanner/c/${id}`;
  const { actor } = await scannerContext(here);
  let msg = "";
  try {
    const r = await staffPurchase(actor, { customerId: id, amountCents: cents(fd, "amount"), receipt: optStr(fd, "receipt"), clientRef: optStr(fd, "clientRef") });
    msg = "points" in r ? `+${pts(r.points)} for ${formatMoney(r.amountCents, actor.currency)}` : "Already added";
  } catch (e) {
    back(here, errMsg(e), "error");
  }
  back(`/scanner?done=${id}`, msg);
}

/** One-tap visit check-in, then back to scanning. */
export async function checkIn(fd: FormData) {
  const id = str(fd, "id");
  const here = `/scanner/c/${id}`;
  const { actor } = await scannerContext(here);
  let msg = "";
  try {
    const r = await staffVisit(actor, { customerId: id, clientRef: optStr(fd, "clientRef") });
    msg = "points" in r ? `Checked in · +${pts(r.points)}` : "Already checked in";
  } catch (e) {
    back(here, errMsg(e), "error");
  }
  back(`/scanner?done=${id}`, msg);
}

/** Managers undo a purchase or check-in added by mistake. */
export async function takeBack(fd: FormData) {
  const here = `/scanner/c/${str(fd, "id")}`;
  const { auth, isManager } = await scannerContext(here);
  let msg = "";
  try {
    if (!isManager) throw new Error("Only managers and owners can take points back");
    msg = takenBackMessage(await takeBackPoints({ orgId: auth.org.id, userId: auth.user.id, locationScope: auth.locationScope }, { actionId: str(fd, "actionId") }));
  } catch (e) {
    back(here, errMsg(e), "error");
  }
  back(here, msg);
}

/** Staff redeem a reward (from the rewards menu, or the standard money-off reward). */
export async function redeem(fd: FormData) {
  const id = str(fd, "id");
  const here = `/scanner/c/${id}`;
  const { actor } = await scannerContext(here);
  try {
    await staffRedeem(actor, { customerId: id, rewardId: optStr(fd, "rewardId") });
  } catch (e) {
    back(here, errMsg(e), "error");
  }
  back(here, `${str(fd, "label") || "Reward"} redeemed`);
}

/** Mark a customer's offer as used. */
export async function applyOffer(fd: FormData) {
  const id = str(fd, "id");
  const here = `/scanner/c/${id}`;
  const { actor } = await scannerContext(here);
  let msg = "";
  try {
    msg = `Offer used: ${await staffUseOffer(actor, { customerId: id, offerId: str(fd, "offerId") })}. Take it off at your till`;
  } catch (e) {
    back(here, errMsg(e), "error");
  }
  back(here, msg);
}

/** Use the customer's birthday discount. */
export async function applyBirthday(fd: FormData) {
  const id = str(fd, "id");
  const here = `/scanner/c/${id}`;
  const { actor } = await scannerContext(here);
  let msg = "";
  try {
    msg = `Birthday discount used. Take ${await staffUseBirthday(actor, { customerId: id })}% off at your till`;
  } catch (e) {
    back(here, errMsg(e), "error");
  }
  back(here, msg);
}

/** Hand over the reward for a full stamp card. */
export async function redeemStamps(fd: FormData) {
  const id = str(fd, "id");
  const here = `/scanner/c/${id}`;
  const { actor } = await scannerContext(here);
  let msg = "";
  try {
    msg = `Stamp card used: ${await staffUseStamps(actor, { customerId: id })}`;
  } catch (e) {
    back(here, errMsg(e), "error");
  }
  back(here, msg);
}

/** Managers start or renew a VIP membership once it's paid for at the till. */
export async function sellVip(fd: FormData) {
  const id = str(fd, "id");
  const here = `/scanner/c/${id}`;
  const { actor, isManager } = await scannerContext(here);
  let msg = "";
  try {
    if (!isManager) throw new Error("Only managers and owners can sell memberships");
    const vip = await staffSellVip(actor, { customerId: id });
    msg = `${vip.name} until ${shortDate(vip.expiresAt)} · ${formatMoney(vip.priceCents, actor.currency)}`;
  } catch (e) {
    back(here, errMsg(e), "error");
  }
  back(here, msg);
}

/** Managers add store credit (e.g. to make up for a wrong order). */
export async function addCredit(fd: FormData) {
  const id = str(fd, "id");
  const here = `/scanner/c/${id}`;
  const { actor, isManager } = await scannerContext(here);
  let msg = "";
  try {
    if (!isManager) throw new Error("Only managers and owners can add store credit");
    const bal = await addStoreCredit(actor, { customerId: id, amountCents: cents(fd, "amount"), note: optStr(fd, "note") });
    msg = `Store credit added · balance ${formatMoney(bal, actor.currency)}`;
  } catch (e) {
    back(here, errMsg(e), "error");
  }
  back(here, msg);
}

export async function spendCredit(fd: FormData) {
  const id = str(fd, "id");
  const here = `/scanner/c/${id}`;
  const { actor } = await scannerContext(here);
  let msg = "";
  try {
    const bal = await spendStoreCredit(actor, { customerId: id, amountCents: cents(fd, "amount") });
    msg = `Store credit used · ${formatMoney(bal, actor.currency)} left`;
  } catch (e) {
    back(here, errMsg(e), "error");
  }
  back(here, msg);
}

/** Text (or email) the customer a review link. */
export async function askReview(fd: FormData) {
  const id = str(fd, "id");
  const here = str(fd, "from") === "scan" ? `/scanner?done=${id}` : `/scanner/c/${id}`;
  const { actor } = await scannerContext(here);
  let msg = "";
  try {
    const how = await staffReviewRequest(actor, { customerId: id });
    msg = `Review link sent by ${how}`;
  } catch (e) {
    back(here, errMsg(e), "error");
  }
  back(here, msg);
}

/** Sell a new gift card at the till. */
export async function sellGift(fd: FormData) {
  const customerId = optStr(fd, "customerId");
  const from = customerId ? `/scanner/c/${customerId}` : "/scanner/gift";
  const { actor } = await scannerContext(from);
  let code = "";
  try {
    const card = await sellGiftCard(actor, { amountCents: cents(fd, "amount"), customerId });
    code = card.code;
  } catch (e) {
    back(from, errMsg(e), "error");
  }
  back(`/scanner/g/${code}`, "Gift card ready. Show the customer the QR code or hand them the code");
}

/** Spend money off a gift card. */
export async function spendGift(fd: FormData) {
  const code = normalizeGiftCode(str(fd, "code")) ?? "";
  const here = code ? `/scanner/g/${code}` : "/scanner/gift";
  const { actor } = await scannerContext(here);
  let msg = "";
  try {
    const after = await spendGiftCard(actor, { code, amountCents: cents(fd, "amount") });
    msg = `${formatMoney(Math.abs(cents(fd, "amount") ?? 0), actor.currency)} taken off · ${formatMoney(after.balanceCents, actor.currency)} left`;
  } catch (e) {
    back(here, errMsg(e), "error");
  }
  back(here, msg);
}

/** Open a gift card by its typed code. */
export async function findGift(fd: FormData) {
  await scannerAuth("/scanner/gift");
  const code = normalizeGiftCode(str(fd, "code"));
  if (!code) back("/scanner/gift", "Gift card codes are 12 letters and numbers", "error");
  redirect(`/scanner/g/${code}`);
}
