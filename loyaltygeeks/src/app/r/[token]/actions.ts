"use server";

import { and, eq, isNull } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import { int, optStr, str } from "@/lib/forms";
import { draftReplyForReview } from "@/server/reviews";

export async function submitFeedback(fd: FormData) {
  const token = str(fd, "token");
  const rating = int(fd, "rating");
  if (!rating || rating < 1 || rating > 5) redirect(`/r/${token}`);
  const reviewId = await db.transaction(async (tx) => {
    // Only the first response per link counts.
    const [req] = await tx
      .update(schema.reviewRequests)
      .set({ respondedAt: new Date() })
      .where(and(eq(schema.reviewRequests.token, token), isNull(schema.reviewRequests.respondedAt)))
      .returning();
    if (!req) return null;
    const [cust] = await tx.select().from(schema.customers).where(eq(schema.customers.id, req.customerId));
    const [r] = await tx
      .insert(schema.reviews)
      .values({
        orgId: req.orgId,
        locationId: req.locationId,
        customerId: req.customerId,
        source: "private",
        rating: rating!,
        authorName: cust?.name ?? null,
        body: optStr(fd, "body")?.slice(0, 2000) ?? null,
      })
      .returning();
    return { id: r.id, orgId: req.orgId };
  });
  // Low ratings get a reply draft ready so the owner can follow up quickly.
  if (reviewId && rating! <= 3) await draftReplyForReview(reviewId.orgId, reviewId.id).catch(() => {});
  redirect(`/r/${token}?done=1`);
}
