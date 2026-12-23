import "server-only";
import { randomBytes } from "node:crypto";
import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { appUrl, sendMessage } from "./messaging";
import { draftReviewReply } from "./ai";
import { renderTemplate } from "@/lib/loyalty";

export const DEFAULT_REVIEW_MESSAGE =
  "Hi {name}, thanks for visiting {business}! How did we do? It takes 10 seconds: {link}";

/** One review request per customer in this many days. */
export const REVIEW_COOLDOWN_DAYS = 30;

const reviewMessage = (template: string, name: string | null, business: string, token: string) =>
  renderTemplate(template, { name: name?.split(" ")[0] ?? "there", business, link: appUrl(`/r/${token}`) });

/**
 * A review link to show or send by hand, for when texting/email isn't set up.
 * An unanswered link from the last 30 days is reused, so tapping twice is fine.
 */
export async function getReviewLink(args: { orgId: string; customerId: string; locationId?: string | null }) {
  const [cust] = await db
    .select()
    .from(schema.customers)
    .where(and(eq(schema.customers.id, args.customerId), eq(schema.customers.orgId, args.orgId)));
  if (!cust) throw new Error("Customer not found");
  const [open] = await db
    .select({ token: schema.reviewRequests.token })
    .from(schema.reviewRequests)
    .where(
      and(
        eq(schema.reviewRequests.orgId, args.orgId),
        eq(schema.reviewRequests.customerId, cust.id),
        isNull(schema.reviewRequests.respondedAt),
        gt(schema.reviewRequests.createdAt, sql`now() - make_interval(days => ${REVIEW_COOLDOWN_DAYS})`),
      ),
    )
    .orderBy(desc(schema.reviewRequests.createdAt))
    .limit(1);
  if (open) return { token: open.token, created: false };
  const token = randomBytes(16).toString("base64url");
  await db
    .insert(schema.reviewRequests)
    .values({ token, orgId: args.orgId, customerId: cust.id, locationId: args.locationId ?? cust.homeLocationId });
  return { token, created: true };
}

/** What to show for a review link, or null if it isn't this customer's or was already answered. */
export async function reviewShare(orgId: string, customerId: string, token: unknown) {
  if (typeof token !== "string" || !token) return null;
  const [row] = await db
    .select({ customer: schema.customers, business: schema.organizations.name })
    .from(schema.reviewRequests)
    .innerJoin(schema.customers, eq(schema.customers.id, schema.reviewRequests.customerId))
    .innerJoin(schema.organizations, eq(schema.organizations.id, schema.reviewRequests.orgId))
    .where(
      and(
        eq(schema.reviewRequests.token, token),
        eq(schema.reviewRequests.orgId, orgId),
        eq(schema.reviewRequests.customerId, customerId),
        isNull(schema.reviewRequests.respondedAt),
      ),
    );
  if (!row) return null;
  // Unsubscribed customers can still scan the code in person, but aren't messaged.
  const canMessage = !row.customer.unsubscribedAt;
  return {
    url: appUrl(`/r/${token}`),
    message: reviewMessage(DEFAULT_REVIEW_MESSAGE, row.customer.name, row.business, token),
    subject: `How was your visit to ${row.business}?`,
    phone: canMessage ? row.customer.phone : null,
    email: canMessage ? row.customer.email : null,
  };
}

/** Create a review request link for a customer and send it. */
export async function sendReviewRequest(args: {
  orgId: string;
  customerId: string;
  locationId?: string | null;
  orderId?: string | null;
  template?: string;
}) {
  const [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, args.orgId));
  const [cust] = await db
    .select()
    .from(schema.customers)
    .where(and(eq(schema.customers.id, args.customerId), eq(schema.customers.orgId, args.orgId)));
  if (!org || !cust) throw new Error("Customer not found");
  const to = cust.phone ?? cust.email;
  if (!to) throw new Error("Customer has no phone or email");

  const token = randomBytes(16).toString("base64url");
  await db.insert(schema.reviewRequests).values({
    token,
    orgId: org.id,
    customerId: cust.id,
    locationId: args.locationId ?? cust.homeLocationId,
    orderId: args.orderId ?? null,
  });
  const body = reviewMessage(args.template ?? DEFAULT_REVIEW_MESSAGE, cust.name, org.name, token);
  return sendMessage({
    orgId: org.id,
    customerId: cust.id,
    channel: cust.phone ? "sms" : "email",
    to,
    subject: cust.phone ? null : `How was your visit to ${org.name}?`,
    body,
    automationType: "review_request",
    dedupeKey: args.orderId ? `review:${args.orderId}` : null,
  });
}

export async function draftReplyForReview(orgId: string, reviewId: string) {
  const [row] = await db
    .select({ review: schema.reviews, org: schema.organizations, locationName: schema.locations.name })
    .from(schema.reviews)
    .innerJoin(schema.organizations, eq(schema.organizations.id, schema.reviews.orgId))
    .leftJoin(schema.locations, eq(schema.locations.id, schema.reviews.locationId))
    .where(and(eq(schema.reviews.id, reviewId), eq(schema.reviews.orgId, orgId)));
  if (!row) throw new Error("Review not found");
  const draft = await draftReviewReply({
    rating: row.review.rating,
    body: row.review.body,
    authorName: row.review.authorName,
    businessName: row.org.name,
    locationName: row.locationName,
    brandVoice: row.org.brandVoice,
  });
  await db
    .update(schema.reviews)
    .set({ replyDraft: draft.text, status: row.review.status === "replied" ? "replied" : "drafted" })
    .where(eq(schema.reviews.id, reviewId));
  return draft;
}
