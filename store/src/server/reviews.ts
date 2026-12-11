import "server-only";
import { createHash } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { csvRecords } from "@/lib/csv";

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
    .orderBy(desc(schema.reviews.reviewedAt));
  const average = rows.length ? rows.reduce((s, r) => s + r.rating, 0) / rows.length : 0;
  return { rows, average };
}
