import { beforeEach, describe, expect, it } from "vitest";
import { importJudgeMeCsv, reviewsFor } from "@/server/reviews";
import { parseCsv } from "@/lib/csv";
import { resetDb } from "./helpers";

const csv = `title,body,rating,review_date,source,curated,reviewer_name,reviewer_email,product_id,product_handle
Love it,"Great fit, ""super"" soft
would buy again",5,2025-03-01 10:00:00 UTC,web,ok,Sam,sam@x.test,1,believe-hoodie
Meh,Spam spam,1,2025-03-02,web,spam,Bot,b@x.test,1,believe-hoodie
Nice,Good,4,2025-04-01,web,ok,Jo,jo@x.test,1,believe-hoodie
`;

describe("Judge.me review import", () => {
  beforeEach(resetDb);

  it("parses quoted fields with commas, quotes and newlines", () => {
    const rows = parseCsv(csv);
    expect(rows[1][1]).toBe('Great fit, "super" soft\nwould buy again');
  });

  it("imports published reviews once, even if the file is uploaded twice", async () => {
    expect(await importJudgeMeCsv(csv)).toEqual({ imported: 2, skipped: 1 });
    expect(await importJudgeMeCsv(csv)).toEqual({ imported: 0, skipped: 3 });
    const r = await reviewsFor("believe-hoodie");
    expect(r.rows).toHaveLength(2);
    expect(r.average).toBe(4.5);
  });
});

describe("customer reviews", () => {
  beforeEach(resetDb);

  async function order(shipped: boolean) {
    const { seedCatalog } = await import("./helpers");
    const { db, schema } = await import("@/db");
    const { m, s30 } = await seedCatalog();
    const [o] = await db
      .insert(schema.orders)
      .values({ token: "tok-1234567890", email: "buyer@x.test", shippingCountry: "CA", currency: "cad", subtotalCents: 3499, totalCents: 3499, paymentStatus: "paid" })
      .returning();
    await db.insert(schema.orderItems).values([
      { orderNumber: o.number, variantId: m.id, fulfillment: "printful", productTitle: "Faith Tee", variantTitle: "M", quantity: 2, unitPriceCents: 3499 },
      { orderNumber: o.number, variantId: s30.id, fulfillment: "manual", productTitle: "Shilajit", variantTitle: "30g", quantity: 1, unitPriceCents: 4500 },
    ]);
    await db.insert(schema.fulfillments).values({ orderNumber: o.number, kind: "printful", status: shipped ? "shipped" : "submitted" });
    return o;
  }

  it("lets a buyer review each product once after it ships, held for approval", async () => {
    const { submitCustomerReview, reviewableProducts, setReviewPublished } = await import("@/server/reviews");
    const o = await order(true);
    expect((await reviewableProducts(o.number)).map((p) => p.handle).sort()).toEqual(["faith-tee", "shilajit"]);
    const id = await submitCustomerReview({ token: o.token, handle: "faith-tee", rating: 5, body: "Love it", name: "Ana" });
    await expect(submitCustomerReview({ token: o.token, handle: "faith-tee", rating: 1, body: "again", name: "Ana" })).rejects.toThrow(/already reviewed/);
    expect((await reviewsFor("faith-tee")).rows).toHaveLength(0); // waiting for approval
    await setReviewPublished(id, true);
    const shown = await reviewsFor("faith-tee");
    expect(shown.rows).toHaveLength(1);
    expect(shown.rows[0]).toMatchObject({ verified: true, orderNumber: o.number, reviewerName: "Ana" });
  });

  it("refuses products not in the order, unknown orders, and orders not shipped yet", async () => {
    const { submitCustomerReview } = await import("@/server/reviews");
    const o = await order(false);
    await expect(submitCustomerReview({ token: o.token, handle: "faith-tee", rating: 5, body: "x y z", name: "" })).rejects.toThrow(/shipped/);
    const { db, schema } = await import("@/db");
    await db.update(schema.fulfillments).set({ status: "shipped" });
    await expect(submitCustomerReview({ token: o.token, handle: "old", rating: 5, body: "x y z", name: "" })).rejects.toThrow(/isn't in this order/);
    await expect(submitCustomerReview({ token: "nope-nope-nope", handle: "faith-tee", rating: 5, body: "x y z", name: "" })).rejects.toThrow(/not found/);
  });
});

describe("email subscribers", () => {
  beforeEach(resetDb);

  it("saves each address once and exports CSV", async () => {
    const { addSubscriber, listSubscribers, subscribersCsv } = await import("@/server/subscribers");
    await addSubscriber("Ana@X.test ", "attire");
    await addSubscriber("ana@x.test", "attire");
    await addSubscriber("bo@x.test", "wellness");
    const rows = await listSubscribers();
    expect(rows.map((r) => r.email).sort()).toEqual(["ana@x.test", "bo@x.test"]);
    expect(rows.every((r) => r.resendSyncedAt === null)).toBe(true); // no RESEND_API_KEY in tests
    expect(subscribersCsv(rows).split("\n")[0]).toBe("email,brand,source,signed_up");
  });
});
