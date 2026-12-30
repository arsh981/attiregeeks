import "server-only";
import { and, eq, gte, inArray, or } from "drizzle-orm";
import { db, schema } from "@/db";
import { deleteStoreProduct, PrintfulError } from "./printful";

/** Printful allows about 120 calls a minute and each product needs one, so bigger selections take several goes. */
export const DELETE_LIMIT = 50;

/** Unpaid checkouts older than this are abandoned (Stripe sessions last an hour; bank payments can take days). */
const OPEN_CHECKOUT_MS = 7 * 24 * 3_600_000;

/**
 * Why a product can't be deleted yet, or null. Orders read the print files from the product when they
 * are sent to Printful, so it has to stay while an order still needs it.
 */
export async function neededByOrder(productId: string) {
  const [row] = await db
    .select({ number: schema.orders.number, payment: schema.orders.paymentStatus })
    .from(schema.orderItems)
    .innerJoin(schema.variants, eq(schema.variants.id, schema.orderItems.variantId))
    .innerJoin(schema.orders, eq(schema.orders.number, schema.orderItems.orderNumber))
    .leftJoin(
      schema.fulfillments,
      and(eq(schema.fulfillments.orderNumber, schema.orders.number), eq(schema.fulfillments.kind, schema.orderItems.fulfillment)),
    )
    .where(
      and(
        eq(schema.variants.productId, productId),
        or(
          and(eq(schema.orders.paymentStatus, "paid"), inArray(schema.fulfillments.status, ["pending", "failed"])),
          and(eq(schema.orders.paymentStatus, "pending"), gte(schema.orders.createdAt, new Date(Date.now() - OPEN_CHECKOUT_MS))),
        ),
      ),
    )
    .limit(1);
  if (!row) return null;
  return row.payment === "paid" ? `order #${row.number} still has to be sent or shipped` : `order #${row.number} is waiting for payment`;
}

/**
 * Deletes products from the shop and from Printful for good. Printful goes first: a product left there
 * would come back with the next "Sync from Printful". Past orders keep their own copy of the name, photo and price.
 */
export async function deleteProducts(ids: string[]) {
  const wanted = [...new Set(ids)];
  const result = { deleted: 0, kept: [] as string[], left: Math.max(0, wanted.length - DELETE_LIMIT) };
  for (const id of wanted.slice(0, DELETE_LIMIT)) {
    const [p] = await db.select().from(schema.products).where(eq(schema.products.id, id));
    if (!p) continue; // already gone
    const reason = await neededByOrder(id);
    if (reason) {
      result.kept.push(`${p.title}: ${reason}`);
      continue;
    }
    try {
      if (p.printfulSyncProductId) await deleteStoreProduct(p.printfulSyncProductId);
    } catch (e) {
      result.kept.push(`${p.title}: Printful said "${e instanceof Error ? e.message : String(e)}"`);
      // Rate limited or not connected: the rest would fail the same way.
      if (e instanceof PrintfulError && [0, 401, 403, 429].includes(e.status)) {
        result.left = wanted.length - result.deleted - result.kept.length;
        break;
      }
      continue;
    }
    // Sizes and colours go with the product (cascade). A design bot draft is marked skipped so its phrase isn't made again.
    await db.batch([
      db.delete(schema.products).where(eq(schema.products.id, id)),
      db.delete(schema.productViews).where(eq(schema.productViews.productId, id)),
      db.update(schema.designDrafts).set({ status: "skipped", decidedAt: new Date(), productId: null }).where(eq(schema.designDrafts.productId, id)),
    ]);
    result.deleted++;
  }
  return result;
}
