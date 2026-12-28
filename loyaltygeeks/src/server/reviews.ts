import "server-only";
import { randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { appUrl, reachableBy, sendMessage } from "./messaging";
import { draftReviewReply } from "./ai";
import { renderTemplate } from "@/lib/loyalty";

export const DEFAULT_REVIEW_MESSAGE =
  "Hi {name}, thanks for visiting {business}! How did we do? It takes 10 seconds: {link}";

/** Don't ask the same customer for a review more often than this. */
export const REVIEW_COOLDOWN_DAYS = 30;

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
  const channel = reachableBy(cust, "sms") ?? (cust.phone ? "sms" : "email");
  const to = channel === "sms" ? cust.phone : cust.email;
  if (!to) throw new Error("Customer has no phone or email");

  const token = randomBytes(16).toString("base64url");
  await db.insert(schema.reviewRequests).values({
    token,
    orgId: org.id,
    customerId: cust.id,
    locationId: args.locationId ?? cust.homeLocationId,
    orderId: args.orderId ?? null,
  });
  const body = renderTemplate(args.template ?? DEFAULT_REVIEW_MESSAGE, {
    name: cust.name?.split(" ")[0] ?? "there",
    business: org.name,
    link: appUrl(`/r/${token}`),
  });
  return sendMessage({
    orgId: org.id,
    customerId: cust.id,
    channel,
    to,
    subject: channel === "sms" ? null : `How was your visit to ${org.name}?`,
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
