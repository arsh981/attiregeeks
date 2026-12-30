import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { DELETE_LIMIT, deleteProducts } from "@/server/delete-products";
import { resetDb, seedCatalog } from "./helpers";

type Seed = Awaited<ReturnType<typeof seedCatalog>>;
let s: Seed;
let calls: string[] = [];
let answer: { status: number; message?: string } = { status: 200 };

const titles = async () => (await db.select({ t: schema.products.title }).from(schema.products)).map((r) => r.t).sort();
const link = (syncId: string) => db.update(schema.products).set({ printfulSyncProductId: syncId }).where(eq(schema.products.id, s.tee.id));

async function order(paymentStatus: "pending" | "paid" | "expired", status?: "pending" | "failed" | "submitted" | "shipped", createdAt = new Date()) {
  const [o] = await db
    .insert(schema.orders)
    .values({ token: crypto.randomUUID(), shippingCountry: "CA", currency: "cad", subtotalCents: 3499, totalCents: 3499, paymentStatus, createdAt })
    .returning();
  await db.insert(schema.orderItems).values({ orderNumber: o.number, variantId: s.m.id, fulfillment: "printful", productTitle: "Faith Tee", variantTitle: "M", quantity: 1, unitPriceCents: 3499 });
  if (status) await db.insert(schema.fulfillments).values({ orderNumber: o.number, kind: "printful", status });
  return o.number;
}

beforeEach(async () => {
  await resetDb();
  await db.delete(schema.designDrafts);
  s = await seedCatalog();
  calls = [];
  answer = { status: 200 };
  vi.stubEnv("PRINTFUL_API_TOKEN", "pf_test");
  vi.stubGlobal("fetch", async (url: string, init?: { method?: string }) => {
    calls.push(`${init?.method} ${new URL(url).pathname}`);
    return Response.json(answer.status === 200 ? { result: [] } : { error: { message: answer.message } }, { status: answer.status });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("deleteProducts", () => {
  it("removes the product, its sizes and its Printful copy, and leaves the others alone", async () => {
    await link("77");
    expect(await deleteProducts([s.tee.id, s.tee.id, "missing"])).toEqual({ deleted: 1, kept: [], left: 0 });
    expect(calls).toEqual(["DELETE /store/products/77"]);
    expect(await titles()).toEqual(["Himalayan Shilajit", "Old thing"]);
    expect(await db.select().from(schema.variants).where(eq(schema.variants.productId, s.tee.id))).toEqual([]);
  });

  it("doesn't call Printful for hand-shipped products", async () => {
    expect((await deleteProducts([s.shilajit.id])).deleted).toBe(1);
    expect(calls).toEqual([]);
  });

  it("still deletes when Printful no longer has it", async () => {
    await link("77");
    answer = { status: 404, message: "Not Found" };
    expect((await deleteProducts([s.tee.id])).deleted).toBe(1);
  });

  it("keeps the product when Printful fails, so a sync can't bring it back", async () => {
    await link("77");
    answer = { status: 500, message: "Oops" };
    expect(await deleteProducts([s.tee.id, s.shilajit.id])).toEqual({ deleted: 1, kept: ['Faith Tee: Printful said "Oops"'], left: 0 });
    expect(await titles()).toContain("Faith Tee");
  });

  it("stops when Printful says slow down", async () => {
    await link("77");
    answer = { status: 429, message: "Slow down" };
    expect(await deleteProducts([s.tee.id, s.shilajit.id])).toMatchObject({ deleted: 0, left: 1 });
    expect(await titles()).toHaveLength(3);
  });

  it.each([
    ["paid", "pending"],
    ["paid", "failed"],
    ["pending", undefined],
  ] as const)("keeps a product a %s order (Printful: %s) still needs", async (payment, status) => {
    const n = await order(payment, status);
    const r = await deleteProducts([s.tee.id]);
    expect(r.deleted).toBe(0);
    expect(r.kept[0]).toContain(`order #${n}`);
  });

  it("deletes after the order went out, and the order keeps its details", async () => {
    const n = await order("paid", "submitted");
    await order("expired");
    await order("pending", undefined, new Date(Date.now() - 8 * 24 * 3_600_000));
    expect((await deleteProducts([s.tee.id])).deleted).toBe(1);
    const [item] = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderNumber, n));
    expect(item).toMatchObject({ productTitle: "Faith Tee", variantId: null, unitPriceCents: 3499 });
  });

  it("marks a design bot draft skipped so it isn't made or approved again", async () => {
    await db.insert(schema.designDrafts).values({ day: "2026-12-20", category: "gym", phraseId: "gym-1", layout: "x", garment: "tee", serial: 1, status: "approved", productId: s.tee.id });
    await deleteProducts([s.tee.id]);
    const [d] = await db.select().from(schema.designDrafts);
    expect(d).toMatchObject({ status: "skipped", productId: null, phraseId: "gym-1" });
    await db.delete(schema.designDrafts);
  });

  it("does a limited number per go and says how many are left", async () => {
    const ids = Array.from({ length: DELETE_LIMIT + 3 }, (_, i) => `x${i}`);
    expect((await deleteProducts(ids)).left).toBe(3);
  });
});
