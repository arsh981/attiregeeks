import "server-only";
import { createHash } from "node:crypto";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { csvRecords } from "@/lib/csv";
import { appUrl, orderAlertEmails } from "./config";
import { sendEmail } from "./email";

/**
 * Import Judge.me's review export (Judge.me → Settings → Import/Export → Export
 * reviews). Only published reviews are imported. Re-importing the same file
 * doesn't create duplicates.
 */
export async function importJudgeMeCsv(text: string) {
  const records = csvRecords(text);
  let imported = 0;
  let skipped = 0;
  for (const r of records) {
    const handle = (r["product_handle"] ?? r["handle"] ?? "").trim();
    const rating = Number(r["rating"]);
    const curated = (r["curated"] ?? "ok").trim().toLowerCase();
    if (!handle || !(rating >= 1 && rating <= 5) || curated === "spam" || curated === "not-yet") {
      skipped++;
      continue;
    }
    const body = (r["body"] ?? "").trim();
    const name = (r["reviewer_name"] ?? r["author"] ?? "").trim() || "Customer";
    const date = r["review_date"] ? new Date(r["review_date"]) : null;
    const key = createHash("sha256").update([handle, name, r["review_date"], body].join("|")).digest("hex");
    const res = await db
      .insert(schema.reviews)
      .values({
        productHandle: handle,
        rating: Math.round(rating),
        title: (r["title"] ?? "").trim() || null,
        body,
        reviewerName: name,
        reviewedAt: date && !isNaN(date.getTime()) ? date : null,
        sourceKey: key,
      })
      .onConflictDoNothing()
      .returning({ id: schema.reviews.id });
    if (res.length) imported++;
    else skipped++;
  }
  return { imported, skipped };
}

export async function reviewsFor(handle: string) {
  const rows = await db
    .select()
    .from(schema.reviews)
    .where(and(eq(schema.reviews.productHandle, handle), eq(schema.reviews.published, true)))
    .orderBy(desc(schema.reviews.reviewedAt), desc(schema.reviews.createdAt));
  const average = rows.length ? rows.reduce((s, r) => s + r.rating, 0) / rows.length : 0;
  return { rows, average };
}

type Order = typeof schema.orders.$inferSelect;

/** Customers can review once something in the order has shipped. */
export async function orderCanBeReviewed(order: Order) {
  if (order.paymentStatus !== "paid") return false;
  const [shipped] = await db
    .select({ id: schema.fulfillments.id })
    .from(schema.fulfillments)
    .where(and(eq(schema.fulfillments.orderNumber, order.number), eq(schema.fulfillments.status, "shipped")))
    .limit(1);
  return Boolean(shipped);
}

/** The products in an order (one entry per product), with the review the buyer already left for each. */
export async function reviewableProducts(orderNumber: number) {
  const rows = await db
    .selectDistinct({ handle: schema.products.handle, title: schema.products.title })
    .from(schema.orderItems)
    .innerJoin(schema.variants, eq(schema.variants.id, schema.orderItems.variantId))
    .innerJoin(schema.products, eq(schema.products.id, schema.variants.productId))
    .where(eq(schema.orderItems.orderNumber, orderNumber));
  if (!rows.length) return [];
  const existing = await db
    .select({ handle: schema.reviews.productHandle, rating: schema.reviews.rating, published: schema.reviews.published })
    .from(schema.reviews)
    .where(and(eq(schema.reviews.orderNumber, orderNumber), inArray(schema.reviews.productHandle, rows.map((r) => r.handle))));
  return rows.map((r) => ({ ...r, review: existing.find((e) => e.handle === r.handle) ?? null }));
}

export type CustomerReview = { token: string; handle: string; rating: number; title?: string; body: string; name: string };

/**
 * A buyer's review, from the private order page. Only products in that order
 * can be reviewed, once per product per order. New reviews wait for approval
 * in /admin/reviews and the team gets an email.
 */
export async function submitCustomerReview(input: CustomerReview) {
  const [order] = await db.select().from(schema.orders).where(eq(schema.orders.token, input.token));
  if (!order) throw new Error("Order not found.");
  if (!(await orderCanBeReviewed(order))) throw new Error("You can review your items once they've shipped.");
  const products = await reviewableProducts(order.number);
  const product = products.find((p) => p.handle === input.handle);
  if (!product) throw new Error("That product isn't in this order.");
  const res = await db
    .insert(schema.reviews)
    .values({
      productHandle: product.handle,
      rating: input.rating,
      title: input.title?.trim() || null,
      body: input.body.trim(),
      reviewerName: input.name.trim() || "Customer",
      reviewedAt: new Date(),
      source: "customer",
      sourceKey: `order:${order.number}:${product.handle}`,
      published: false,
      orderNumber: order.number,
      email: order.email,
      verified: true,
    })
    .onConflictDoNothing()
    .returning({ id: schema.reviews.id });
  if (!res.length) throw new Error("You've already reviewed this item. Thank you!");
  await sendEmail({
    to: orderAlertEmails(),
    subject: `New ${input.rating}★ review waiting for approval`,
    text: [
      `${input.name || "A customer"} (order #${order.number}) reviewed ${product.title}:`,
      "",
      `${"★".repeat(input.rating)}${"☆".repeat(5 - input.rating)} ${input.title ?? ""}`.trim(),
      input.body.trim(),
      "",
      `Approve or hide it: ${appUrl("/admin/reviews")}`,
    ].join("\n"),
  });
  return res[0].id;
}

export async function setReviewPublished(id: string, published: boolean) {
  await db.update(schema.reviews).set({ published }).where(eq(schema.reviews.id, id));
}

export async function deleteReview(id: string) {
  await db.delete(schema.reviews).where(eq(schema.reviews.id, id));
}

/** For /admin/reviews: reviews waiting for approval first, then the newest. */
export async function reviewsForAdmin(limit = 100) {
  const pending = await db
    .select()
    .from(schema.reviews)
    .where(eq(schema.reviews.published, false))
    .orderBy(desc(schema.reviews.createdAt));
  const recent = await db
    .select()
    .from(schema.reviews)
    .where(eq(schema.reviews.published, true))
    .orderBy(desc(schema.reviews.createdAt))
    .limit(limit);
  return { pending, recent };
}
