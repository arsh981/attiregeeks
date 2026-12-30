import { db, schema } from "@/db";

export async function resetDb() {
  await db.batch([
    db.delete(schema.productViews),
    db.delete(schema.emailOptOuts),
    db.delete(schema.authTokens),
    db.delete(schema.customerSessions),
    db.delete(schema.customers),
    db.delete(schema.fulfillments),
    db.delete(schema.orderItems),
    db.delete(schema.orders),
    db.delete(schema.variants),
    db.delete(schema.products),
    db.delete(schema.reviews),
    db.delete(schema.pages),
    db.delete(schema.subscribers),
    db.delete(schema.settings),
    db.delete(schema.discountCodes),
  ]);
}

/** A Printful tee (two sizes) and a hand-shipped shilajit. */
export async function seedCatalog() {
  const [tee] = await db
    .insert(schema.products)
    .values({ handle: "faith-tee", title: "Faith Tee", brand: "attire", fulfillment: "printful", optionNames: ["Size"], images: ["https://img.test/tee.png"], productType: "T-Shirts" })
    .returning();
  const [shilajit] = await db
    .insert(schema.products)
    .values({ handle: "shilajit", title: "Himalayan Shilajit", brand: "wellness", fulfillment: "manual", optionNames: ["Size"] })
    .returning();
  const [hidden] = await db
    .insert(schema.products)
    .values({ handle: "old", title: "Old thing", visible: false, fulfillment: "manual" })
    .returning();
  const [m, l, s30, old] = await db
    .insert(schema.variants)
    .values([
      { productId: tee.id, title: "M", options: ["M"], priceCents: 3499, printfulVariantId: 4012, printfulFiles: [{ type: "default", url: "https://files.test/front.png" }], position: 1 },
      { productId: tee.id, title: "L", options: ["L"], priceCents: 3499, printfulVariantId: 4013, printfulFiles: [{ type: "default", url: "https://files.test/front.png" }], position: 2 },
      { productId: shilajit.id, title: "30g", options: ["30g"], priceCents: 4500 },
      { productId: hidden.id, title: "Default Title", priceCents: 100 },
    ])
    .returning();
  return { tee, shilajit, m, l, s30, old };
}
