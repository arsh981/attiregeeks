"use server";

import { revalidatePath } from "next/cache";
import { and, desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireAuth, assertLocationAccess } from "@/lib/auth";
import { back, bool, cents, errMsg, int, optStr, str } from "@/lib/forms";
import { cleanRewardLevels, cleanTiers, isCurrency, MAX_REWARD_LEVELS } from "@/lib/loyalty";
import { parseOptions } from "@/lib/menu-options";
import type { MenuPhoto } from "@/lib/menu-photo";
import { cleanHours, DAYS, TIME_ZONES } from "@/lib/hours";
import { bookDriver, cancelDriver, markOutForDelivery } from "@/server/deliveries";
import { cancelOnClover, sendOrderToClover } from "@/server/clover-orders";
import { addMember } from "@/server/team";
import { recordInStoreSale, redeemRewardInStore, setOrderStatus, type OrderStatus } from "@/server/orders";
import { applyPoints, saveRewardLevels, upsertCustomer } from "@/server/customers";
import { draftReplyForReview, sendReviewRequest } from "@/server/reviews";
import { refundOrder } from "@/server/payments";
import { deliver, deliveryConfigured, sendMessage } from "@/server/messaging";
import { cardUrl, refreshAppleCardsForOrg, updateGoogleClass } from "@/server/wallet";
import { CARD_IMAGE_SPECS, removeStoreLogo, saveCardDesign, saveStoreLogo, type CardImageName } from "@/server/card-design";
import { cleanPhoto, removeMenuPhoto, saveMenuPhoto } from "@/server/menu-photos";
import { newLocationLink, renameLocation, renameOrg } from "@/server/store-links";
import { syncSubscriptionQuantity } from "@/server/billing";
import { runAutomation, AUTOMATION_DEFAULTS, type AutomationType } from "@/server/automations";
import type { SegmentRules } from "@/db/schema";

// ---------- Orders ----------

export async function updateOrderStatus(fd: FormData) {
  const auth = await requireAuth();
  const status = str(fd, "status") as OrderStatus;
  let refunded = false;
  let driver: string | null = null;
  let clover: string | null = null;
  try {
    const [o] = await db
      .select({ locationId: schema.orders.locationId })
      .from(schema.orders)
      .where(and(eq(schema.orders.id, str(fd, "orderId")), eq(schema.orders.orgId, auth.org.id)));
    if (!o) throw new Error("Order not found");
    assertLocationAccess(auth, o.locationId);
    await setOrderStatus(auth.org.id, str(fd, "orderId"), status);
    // Food is being made, so get a driver on the way. Cancelling calls the driver off.
    if (status === "preparing") driver = await bookDriver(auth.org.id, str(fd, "orderId"));
    if (status === "cancelled") driver = await cancelDriver(auth.org.id, str(fd, "orderId"));
    if (status === "cancelled" && (await refundOrder(str(fd, "orderId")))) refunded = true;
    if (status === "cancelled") clover = await cancelOnClover(str(fd, "orderId"));
  } catch (e) {
    back("/dashboard/orders", errMsg(e), "error");
  }
  const done = refunded ? "Order cancelled and refunded to the customer's card" : `Order marked ${status}`;
  back("/dashboard/orders", [done, driver, clover].filter(Boolean).join(". "));
}

/** Send an online order to Clover (again), or print it there once more. */
export async function sendToClover(fd: FormData) {
  const auth = await requireAuth();
  const orderId = str(fd, "orderId");
  let msg: string | null = null;
  try {
    const [o] = await db
      .select({ locationId: schema.orders.locationId })
      .from(schema.orders)
      .where(and(eq(schema.orders.id, orderId), eq(schema.orders.orgId, auth.org.id)));
    if (!o) throw new Error("Order not found");
    assertLocationAccess(auth, o.locationId);
    msg = await sendOrderToClover(orderId, { staff: true });
  } catch (e) {
    back("/dashboard/orders", errMsg(e), "error");
  }
  back("/dashboard/orders", msg ?? "This order is already being sent to Clover");
}

/** Delivery buttons on an order: book a driver (again), deliver it ourselves, or say our driver has left. */
export async function deliveryStep(fd: FormData) {
  const auth = await requireAuth();
  const orderId = str(fd, "orderId");
  const step = str(fd, "step");
  let msg: string | null = null;
  try {
    const [o] = await db
      .select({ locationId: schema.orders.locationId })
      .from(schema.orders)
      .where(and(eq(schema.orders.id, orderId), eq(schema.orders.orgId, auth.org.id)));
    if (!o) throw new Error("Order not found");
    assertLocationAccess(auth, o.locationId);
    if (step === "book" || step === "own") msg = await bookDriver(auth.org.id, orderId, step === "own");
    else if (step === "left") {
      await markOutForDelivery(auth.org.id, orderId);
      msg = "The customer now sees the order is on its way";
    }
  } catch (e) {
    back("/dashboard/orders", errMsg(e), "error");
  }
  back("/dashboard/orders", msg ?? "A driver is already booked for this order");
}

export async function inStoreSale(fd: FormData) {
  const auth = await requireAuth();
  const locationId = str(fd, "locationId");
  let msg = "";
  try {
    assertLocationAccess(auth, locationId);
    const amount = cents(fd, "amount");
    const r = await recordInStoreSale({
      orgId: auth.org.id,
      locationId,
      amountCents: amount ?? 0,
      customer: { phone: optStr(fd, "phone"), email: optStr(fd, "email"), name: optStr(fd, "name"), marketingOptIn: bool(fd, "optIn") },
    });
    msg = `${r.points} points added for ${r.customer.name ?? r.customer.phone ?? r.customer.email}. New balance: ${r.customer.pointsBalance + r.points}.`;
  } catch (e) {
    back("/dashboard/orders", errMsg(e), "error");
  }
  back("/dashboard/orders", msg);
}

// ---------- Menu ----------

export async function saveMenuItem(fd: FormData) {
  const auth = await requireAuth("manager");
  const id = optStr(fd, "id");
  const price = cents(fd, "price");
  if (!str(fd, "name") || price == null || price < 0) back("/dashboard/menu", "Name and a valid price are required", "error");
  let options;
  let photo: MenuPhoto | null = null;
  try {
    options = parseOptions(str(fd, "options"));
    // Only the "Add item" form sends a photo; on saved items it's uploaded by itself.
    if (!id && str(fd, "photoSmall")) photo = cleanPhoto({ small: str(fd, "photoSmall"), large: str(fd, "photoLarge") });
  } catch (e) {
    back("/dashboard/menu", errMsg(e), "error");
  }
  let categoryId = optStr(fd, "categoryId");
  const newCat = optStr(fd, "newCategory");
  if (newCat) {
    const [cat] = await db.insert(schema.menuCategories).values({ orgId: auth.org.id, name: newCat }).returning();
    categoryId = cat.id;
  }
  const values = {
    name: str(fd, "name"),
    description: optStr(fd, "description"),
    priceCents: price!,
    categoryId,
    options,
    active: id ? bool(fd, "active") : true,
  };
  if (id) {
    await db
      .update(schema.menuItems)
      .set(values)
      .where(and(eq(schema.menuItems.id, id), eq(schema.menuItems.orgId, auth.org.id)));
  } else {
    await db.transaction(async (tx) => {
      const [item] = await tx.insert(schema.menuItems).values({ ...values, orgId: auth.org.id }).returning({ id: schema.menuItems.id });
      if (photo) await tx.insert(schema.menuPhotos).values({ itemId: item.id, orgId: auth.org.id, ...photo });
    });
  }
  back("/dashboard/menu", id ? "Item updated" : "Item added");
}

/** Saves (or with null removes) an item's photo without leaving the page. Answers with an error message, if any. */
export async function setMenuPhoto(itemId: string, photo: MenuPhoto | null): Promise<{ error?: string }> {
  const auth = await requireAuth("manager");
  try {
    if (photo) await saveMenuPhoto(auth.org.id, itemId, photo);
    else await removeMenuPhoto(auth.org.id, itemId);
  } catch (e) {
    return { error: errMsg(e) };
  }
  revalidatePath("/dashboard/menu");
  return {};
}

/** Saves (or with null, removes) the logo at the top of the ordering page. */
export async function setStoreLogo(png: string | null): Promise<{ error?: string }> {
  const auth = await requireAuth("owner");
  try {
    if (png) await saveStoreLogo(auth.org.id, png);
    else await removeStoreLogo(auth.org.id);
  } catch (e) {
    return { error: errMsg(e) };
  }
  revalidatePath("/dashboard/menu");
  return {};
}

// ---------- Customers ----------

export async function addCustomer(fd: FormData) {
  const auth = await requireAuth();
  let id = "";
  try {
    const c = await upsertCustomer(db, auth.org.id, {
      name: optStr(fd, "name"),
      phone: optStr(fd, "phone"),
      email: optStr(fd, "email"),
      birthday: optStr(fd, "birthday"),
      marketingOptIn: bool(fd, "optIn"),
      homeLocationId: auth.locationScope,
    });
    id = c.id;
  } catch (e) {
    back("/dashboard/customers", errMsg(e), "error");
  }
  back(`/dashboard/customers/${id}`, "Saved");
}

export async function updateCustomer(fd: FormData) {
  const auth = await requireAuth();
  const id = str(fd, "id");
  const tags = str(fd, "tags")
    .split(",")
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
  try {
    await db
      .update(schema.customers)
      .set({
        name: optStr(fd, "name"),
        birthday: optStr(fd, "birthday"),
        tags,
        // Someone who unsubscribed can only opt back in themselves.
        marketingOptIn: bool(fd, "optIn") ? sql<boolean>`${schema.customers.unsubscribedAt} is null` : false,
      })
      .where(and(eq(schema.customers.id, id), eq(schema.customers.orgId, auth.org.id)));
  } catch (e) {
    back(`/dashboard/customers/${id}`, errMsg(e), "error");
  }
  back(`/dashboard/customers/${id}`, "Customer updated");
}

export async function adjustPoints(fd: FormData) {
  const auth = await requireAuth("manager");
  const id = str(fd, "id");
  const pts = int(fd, "points");
  try {
    // Someone limited to one location gives points on that location's account, not the brand's.
    if (!pts) throw new Error("Enter a points amount (use a minus sign to remove)");
    await db.transaction((tx) =>
      applyPoints(tx, { orgId: auth.org.id, customerId: id, points: pts, type: "adjust", locationId: auth.locationScope, note: optStr(fd, "note") ?? `By ${auth.user.name}` }),
    );
  } catch (e) {
    back(`/dashboard/customers/${id}`, errMsg(e), "error");
  }
  back(`/dashboard/customers/${id}`, "Points updated");
}

/** Text or email a customer the link to their loyalty card (and wallet buttons). */
export async function sendCardLink(fd: FormData) {
  const auth = await requireAuth();
  const id = str(fd, "id");
  const channel = str(fd, "channel") === "email" ? "email" : "sms";
  try {
    const [c] = await db
      .select()
      .from(schema.customers)
      .where(and(eq(schema.customers.id, id), eq(schema.customers.orgId, auth.org.id)));
    if (!c) throw new Error("Customer not found");
    const to = channel === "sms" ? c.phone : c.email;
    if (!to) throw new Error(channel === "sms" ? "This customer has no phone number" : "This customer has no email");
    if (!deliveryConfigured()[channel])
      throw new Error(
        channel === "sms"
          ? "Not sent: texting isn't set up yet. Use \"Text from my phone\" instead."
          : "Not sent: email isn't set up yet. Use \"Email from my app\" instead.",
      );
    const sent = await sendMessage({
      orgId: auth.org.id,
      customerId: c.id,
      channel,
      to,
      subject: channel === "email" ? `Your ${auth.org.name} rewards card` : null,
      body: `Here's your ${auth.org.name} rewards card: ${cardUrl(c.id)}`,
    });
    if (!sent) throw new Error("Not sent: this customer has unsubscribed from messages");
    const [last] = await db
      .select({ status: schema.messages.status, error: schema.messages.error })
      .from(schema.messages)
      .where(and(eq(schema.messages.customerId, c.id), eq(schema.messages.channel, channel)))
      .orderBy(desc(schema.messages.createdAt))
      .limit(1);
    if (last && last.status !== "sent") throw new Error(`Not sent: ${last.error ?? "the provider didn't accept it"}`);
  } catch (e) {
    back(`/dashboard/customers/${id}`, errMsg(e), "error");
  }
  back(`/dashboard/customers/${id}`, channel === "sms" ? "Card link texted" : "Card link emailed");
}

/** Points for a purchase on a customer already on file (tier bonus included). */
export async function addCustomerPurchase(fd: FormData) {
  const auth = await requireAuth();
  const id = str(fd, "id");
  const locationId = str(fd, "locationId");
  let msg = "";
  try {
    assertLocationAccess(auth, locationId);
    const r = await recordInStoreSale({ orgId: auth.org.id, locationId, amountCents: cents(fd, "amount") ?? 0, customer: { id } });
    msg = `${r.points} points added`;
  } catch (e) {
    back(`/dashboard/customers/${id}`, errMsg(e), "error");
  }
  back(`/dashboard/customers/${id}`, msg);
}

export async function redeemReward(fd: FormData) {
  const auth = await requireAuth();
  const id = str(fd, "id");
  const locationId = str(fd, "locationId");
  try {
    assertLocationAccess(auth, locationId);
    await redeemRewardInStore({ orgId: auth.org.id, locationId, customerId: id, rewardId: optStr(fd, "rewardId") });
  } catch (e) {
    back(`/dashboard/customers/${id}`, errMsg(e), "error");
  }
  back(`/dashboard/customers/${id}`, "Reward redeemed");
}

export async function requestReview(fd: FormData) {
  const auth = await requireAuth();
  const id = str(fd, "id");
  let sent = false;
  const can = deliveryConfigured();
  if (!can.sms && !can.email) back(`/dashboard/customers/${id}`, "Not sent: texting and email aren't set up yet", "error");
  try {
    sent = await sendReviewRequest({ orgId: auth.org.id, customerId: id });
  } catch (e) {
    back(`/dashboard/customers/${id}`, errMsg(e), "error");
  }
  if (!sent) back(`/dashboard/customers/${id}`, "Not sent: this customer unsubscribed from messages", "error");
  back(`/dashboard/customers/${id}`, "Review request sent");
}

// ---------- Segments ----------

export async function saveSegment(fd: FormData) {
  const auth = await requireAuth("manager");
  const rules: SegmentRules = {};
  const n = (k: keyof SegmentRules) => {
    const v = int(fd, k);
    if (v != null) (rules as Record<string, unknown>)[k] = v;
  };
  n("minVisits");
  n("maxVisits");
  n("inactiveDays");
  n("activeWithinDays");
  n("birthdayMonth");
  n("minPoints");
  const spent = cents(fd, "minSpent");
  if (spent != null) rules.minSpentCents = spent;
  if (optStr(fd, "tag")) rules.tag = str(fd, "tag").toLowerCase();
  if (optStr(fd, "locationId")) rules.locationId = str(fd, "locationId");
  if (bool(fd, "marketingOptInOnly")) rules.marketingOptInOnly = true;
  const name = str(fd, "name");
  if (!name) back("/dashboard/segments", "Give the segment a name", "error");
  await db.insert(schema.segments).values({ orgId: auth.org.id, name, rules });
  back("/dashboard/segments", `Segment "${name}" saved`);
}

export async function deleteSegment(fd: FormData) {
  const auth = await requireAuth("manager");
  await db.delete(schema.segments).where(and(eq(schema.segments.id, str(fd, "id")), eq(schema.segments.orgId, auth.org.id)));
  back("/dashboard/segments", "Segment deleted");
}

// ---------- Reviews ----------

export async function addReview(fd: FormData) {
  const auth = await requireAuth();
  const rating = int(fd, "rating");
  if (!rating || rating < 1 || rating > 5) back("/dashboard/reviews", "Pick a rating from 1 to 5", "error");
  const [r] = await db
    .insert(schema.reviews)
    .values({
      orgId: auth.org.id,
      locationId: optStr(fd, "locationId"),
      source: (str(fd, "source") || "google") as "google" | "other",
      rating: rating!,
      authorName: optStr(fd, "authorName"),
      body: optStr(fd, "body"),
    })
    .returning();
  await draftReplyForReview(auth.org.id, r.id);
  back("/dashboard/reviews", "Review added and a reply drafted");
}

export async function draftReply(fd: FormData) {
  const auth = await requireAuth();
  let source = "";
  try {
    source = (await draftReplyForReview(auth.org.id, str(fd, "id"))).source;
  } catch (e) {
    back("/dashboard/reviews", errMsg(e), "error");
  }
  back("/dashboard/reviews", source === "ai" ? "AI reply drafted" : "Reply drafted from template (add an Anthropic API key for AI replies)");
}

export async function saveReply(fd: FormData) {
  const auth = await requireAuth();
  const text = str(fd, "reply");
  if (!text) back("/dashboard/reviews", "Reply is empty", "error");
  await db
    .update(schema.reviews)
    .set({ replyText: text, replyDraft: text, status: "replied" })
    .where(and(eq(schema.reviews.id, str(fd, "id")), eq(schema.reviews.orgId, auth.org.id)));
  back("/dashboard/reviews", "Reply saved. Copy it to Google if this is a Google review.");
}

// ---------- Automations ----------

export async function saveAutomation(fd: FormData) {
  const auth = await requireAuth("manager");
  const type = str(fd, "type") as AutomationType;
  if (!(type in AUTOMATION_DEFAULTS)) back("/dashboard/automations", "Unknown automation", "error");
  const config = {
    ...AUTOMATION_DEFAULTS[type].config,
    ...(int(fd, "inactiveDays") != null && { inactiveDays: int(fd, "inactiveDays")! }),
    ...(int(fd, "bonusPoints") != null && { bonusPoints: int(fd, "bonusPoints")! }),
    ...(int(fd, "delayHours") != null && { delayHours: int(fd, "delayHours")! }),
    ...(optStr(fd, "subject") && { subject: str(fd, "subject") }),
    ...(optStr(fd, "message") && { message: str(fd, "message") }),
  };
  await db
    .insert(schema.automations)
    .values({ orgId: auth.org.id, type, enabled: bool(fd, "enabled"), config })
    .onConflictDoUpdate({
      target: [schema.automations.orgId, schema.automations.type],
      set: { enabled: bool(fd, "enabled"), config },
    });
  back("/dashboard/automations", `${AUTOMATION_DEFAULTS[type].title} saved`);
}

export async function runAutomationNow(fd: FormData) {
  const auth = await requireAuth("manager");
  const type = str(fd, "type") as AutomationType;
  const n = await runAutomation(auth.org.id, type, { force: true });
  back("/dashboard/automations", `${AUTOMATION_DEFAULTS[type].title}: ${n} message${n === 1 ? "" : "s"} queued`);
}

// ---------- Locations ----------

export async function saveLocation(fd: FormData) {
  const auth = await requireAuth("owner");
  const id = optStr(fd, "id");
  const name = str(fd, "name");
  if (!name) back("/dashboard/locations", "Location name is required", "error");
  const values = {
    address: optStr(fd, "address"),
    phone: optStr(fd, "phone"),
    googleReviewUrl: optStr(fd, "googleReviewUrl"),
    acceptingOrders: id ? bool(fd, "acceptingOrders") : true,
    isFranchise: bool(fd, "isFranchise"),
  };
  try {
    if (id) {
      await db.transaction(async (tx) => {
        await renameLocation(tx, auth.org, id, name, optStr(fd, "link"));
        await tx
          .update(schema.locations)
          .set(values)
          .where(and(eq(schema.locations.id, id), eq(schema.locations.orgId, auth.org.id)));
      });
    } else {
      await db.transaction(async (tx) => {
        const slug = await newLocationLink(tx, auth.org, name);
        const [same] = await tx
          .select({ id: schema.locations.id })
          .from(schema.locations)
          .where(and(eq(schema.locations.orgId, auth.org.id), sql`lower(${schema.locations.name}) = lower(${name})`));
        if (same) throw new Error("A location with that name already exists");
        await tx.insert(schema.locations).values({ ...values, name, orgId: auth.org.id, slug });
      });
      await syncSubscriptionQuantity(auth.org.id);
    }
  } catch (e) {
    back("/dashboard/locations", errMsg(e), "error");
  }
  back("/dashboard/locations", id ? "Location updated" : "Location added");
}

export async function saveHours(fd: FormData) {
  const auth = await requireAuth("owner");
  const timeZone = str(fd, "timeZone");
  try {
    if (!TIME_ZONES.some(([z]) => z === timeZone)) throw new Error("Pick a time zone");
    const hours = cleanHours(DAYS.map((_, i) => ({ open: str(fd, `open${i}`), close: str(fd, `close${i}`) })));
    await db
      .update(schema.locations)
      .set({ hours, timeZone })
      .where(and(eq(schema.locations.id, str(fd, "id")), eq(schema.locations.orgId, auth.org.id)));
  } catch (e) {
    back("/dashboard/locations", errMsg(e), "error");
  }
  back("/dashboard/locations", "Opening hours saved");
}

// ---------- Team ----------

export async function addTeamMember(fd: FormData) {
  const auth = await requireAuth("owner");
  const email = str(fd, "email").toLowerCase();
  const password = str(fd, "password");
  const role = str(fd, "role") as "owner" | "manager" | "staff";
  let msg = "";
  try {
    if (!["owner", "manager", "staff"].includes(role)) throw new Error("Pick a role");
    const locationId = optStr(fd, "locationId");
    if (locationId) assertLocationAccess(auth, locationId);
    const { isNew } = await addMember({ orgId: auth.org.id, email, name: str(fd, "name"), password, role, locationId });
    msg = isNew
      ? `${email} added. Share the temporary password with them, and ask them to press Change password after logging in.`
      : `${email} added. They already have a LoyaltyGeeks login, so they keep their own password and switch to ${auth.org.name} from their business menu.`;
  } catch (e) {
    back("/dashboard/team", errMsg(e), "error");
  }
  back("/dashboard/team", msg);
}

export async function removeTeamMember(fd: FormData) {
  const auth = await requireAuth("owner");
  const id = str(fd, "membershipId");
  const [m] = await db.select().from(schema.memberships).where(and(eq(schema.memberships.id, id), eq(schema.memberships.orgId, auth.org.id)));
  if (!m) back("/dashboard/team", "Not found", "error");
  if (m.userId === auth.user.id) back("/dashboard/team", "You can't remove yourself", "error");
  await db.delete(schema.memberships).where(eq(schema.memberships.id, id));
  back("/dashboard/team", "Team member removed");
}

// ---------- Settings ----------

export async function saveSettings(fd: FormData) {
  const auth = await requireAuth("owner");
  const ppd = int(fd, "pointsPerDollar");
  const tax = Number(str(fd, "taxRate") || "0");
  if (!ppd || ppd < 0 || !Number.isFinite(tax) || tax < 0 || tax > 30) {
    back("/dashboard/settings", "Check the loyalty and tax numbers", "error");
  }
  try {
    await db.transaction(async (tx) => {
      await renameOrg(tx, auth.org.id, str(fd, "name") || auth.org.name, optStr(fd, "link"));
      await tx
        .update(schema.organizations)
        .set({
          pointsPerDollar: ppd!,
          taxRateBps: Math.round(tax * 100),
          currency: isCurrency(str(fd, "currency")) ? str(fd, "currency").toLowerCase() : auth.org.currency,
          googleReviewUrl: optStr(fd, "googleReviewUrl"),
          brandVoice: str(fd, "brandVoice") || auth.org.brandVoice,
        })
        .where(eq(schema.organizations.id, auth.org.id));
    });
  } catch (e) {
    back("/dashboard/settings", errMsg(e), "error");
  }
  back("/dashboard/settings", "Settings saved");
}

// ---------- Payments ----------

export async function savePaymentSettings(fd: FormData) {
  const auth = await requireAuth("owner");
  await db
    .update(schema.organizations)
    .set({ allowPayAtPickup: bool(fd, "allowPayAtPickup") })
    .where(eq(schema.organizations.id, auth.org.id));
  back("/dashboard/payments", "Payment options saved");
}

// ---------- Messages ----------

export async function retryMessage(fd: FormData) {
  const auth = await requireAuth("manager");
  const [m] = await db
    .select()
    .from(schema.messages)
    .where(and(eq(schema.messages.id, str(fd, "id")), eq(schema.messages.orgId, auth.org.id)));
  if (!m) back("/dashboard/messages", "Message not found", "error");
  await deliver(m.id, auth.org.name);
  back("/dashboard/messages", "Tried sending again");
}

// ---------- Loyalty program (tiers, rewards menu, join bonus) ----------

export async function saveProgram(fd: FormData) {
  const auth = await requireAuth("owner");
  try {
    const tiers = [0, 1, 2, 3].map((i) => ({
      name: optStr(fd, `tierName${i}`) ?? "",
      minPoints: int(fd, `tierMin${i}`) ?? 0,
      bonusPct: int(fd, `tierBonus${i}`) ?? 0,
    }));
    const clean = cleanTiers(tiers);
    if (new Set(clean.map((t) => t.minPoints)).size !== clean.length) throw new Error("Each tier needs a different points level");
    const joinBonus = int(fd, "joinBonusPoints") ?? 0;
    if (joinBonus < 0 || joinBonus > 100000) throw new Error("Join bonus must be between 0 and 100,000 points");
    await db.update(schema.organizations).set({ tiers: clean, joinBonusPoints: joinBonus }).where(eq(schema.organizations.id, auth.org.id));
  } catch (e) {
    back("/dashboard/program", errMsg(e), "error");
  }
  back("/dashboard/program", "Program saved");
}

/** Money-off levels, e.g. 10,000 points = $5 off, 20,000 = $10 off. */
export async function saveLevels(fd: FormData) {
  const auth = await requireAuth("owner");
  try {
    const rows = Array.from({ length: MAX_REWARD_LEVELS }, (_, i) => {
      const points = str(fd, `levelPoints${i}`).replace(/[,\s]/g, "");
      const off = str(fd, `levelOff${i}`).trim();
      // NaN (not a number) fails the check, so a typo gives an error rather than dropping the row.
      return { points: points ? Math.round(Number(points)) : null, valueCents: off ? (cents(fd, `levelOff${i}`) ?? NaN) : null };
    });
    await saveRewardLevels(auth.org, cleanRewardLevels(rows));
    await refreshCards(auth.org.id);
  } catch (e) {
    back("/dashboard/program", errMsg(e), "error");
  }
  back("/dashboard/program", "Reward levels saved");
}

export async function addReward(fd: FormData) {
  const auth = await requireAuth("owner");
  try {
    const name = str(fd, "name").trim().slice(0, 60);
    const cost = int(fd, "pointsCost");
    if (!name) throw new Error("Give the reward a name, e.g. Free coffee");
    if (!cost || cost <= 0) throw new Error("Enter how many points it costs");
    await db.insert(schema.rewards).values({ orgId: auth.org.id, name, pointsCost: cost });
    await refreshCards(auth.org.id);
  } catch (e) {
    back("/dashboard/program", errMsg(e), "error");
  }
  back("/dashboard/program", "Reward added");
}

export async function removeReward(fd: FormData) {
  const auth = await requireAuth("owner");
  await db
    .update(schema.rewards)
    .set({ active: false })
    .where(and(eq(schema.rewards.id, str(fd, "id")), eq(schema.rewards.orgId, auth.org.id)));
  await refreshCards(auth.org.id);
  back("/dashboard/program", "Reward removed");
}

/** Apple Wallet cards list the rewards, so ask them to update when the rewards change. */
async function refreshCards(orgId: string) {
  await refreshAppleCardsForOrg(orgId).catch((e) => console.error("[wallet] Apple rewards refresh failed", e));
}

// ---------- Wallet card design ----------

/** Owner saves the card colors, logo and banner. Every customer's wallet card picks up the new look. */
export async function saveCardDesignAction(fd: FormData) {
  const auth = await requireAuth("owner");
  try {
    const images: Partial<Record<CardImageName, string>> = {};
    for (const name of Object.keys(CARD_IMAGE_SPECS) as CardImageName[]) {
      const v = fd.get(`img:${name}`);
      if (typeof v === "string" && v) images[name] = v;
    }
    const remove = (["logo", "banner"] as const).filter((k) => fd.get(`remove:${k}`) === "1");
    await saveCardDesign(auth.org.id, {
      colors: { backgroundColor: str(fd, "backgroundColor"), textColor: str(fd, "textColor"), labelColor: str(fd, "labelColor") },
      barcode: str(fd, "barcode") === "code128" ? "code128" : "qr",
      images,
      remove,
    });
    await Promise.all([
      updateGoogleClass(auth.org.id).catch((e) => console.error("[wallet] Google design update failed", e)),
      refreshAppleCardsForOrg(auth.org.id).catch((e) => console.error("[wallet] Apple design refresh failed", e)),
    ]);
  } catch (e) {
    back("/dashboard/wallet", errMsg(e), "error");
  }
  back("/dashboard/wallet", "Card design saved. Cards already in customers' wallets update in a few minutes.");
}
