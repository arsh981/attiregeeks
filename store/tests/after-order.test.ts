import { describe, expect, it } from "vitest";
import { mkdirSync, writeFileSync } from "node:fs";
import type { schema } from "@/db";
import { deliveryDays, firstName, orderSteps, packingSlipMessage } from "@/lib/after-order";
import { renderEmailHtml } from "@/server/email-layout";
import { receiptEmail, shippedEmail } from "@/server/orders";

const order = {
  number: 1042,
  token: "tok",
  brand: "attire",
  currency: "cad",
  shippingCountry: "CA",
  shippingAddress: { name: "maya singh", line1: "1 King St W", city: "Toronto", state: "ON", postalCode: "M5H 1A1", country: "CA" },
  shippingCents: 849,
  discountCents: 1000,
  discountCode: "WELCOME-AB2",
  discountPercent: 10,
  totalCents: 9849,
} as typeof schema.orders.$inferSelect;
const item = (over: Partial<typeof schema.orderItems.$inferSelect>) =>
  ({ id: "i", orderNumber: 1042, variantId: null, fulfillment: "printful", quantity: 1, imageUrl: null, ...over }) as typeof schema.orderItems.$inferSelect;
const items = [
  item({ productTitle: "Push Your Limits Hoodie", variantTitle: "Carbon Grey / M", unitPriceCents: 5000, imageUrl: "/media/products/hoodie.jpg" }),
  item({ productTitle: "Tee <b>", variantTitle: "Sage / M", unitPriceCents: 2500, quantity: 2 }),
];
const parcel = { kind: "printful" as const, carrier: "Canada Post", trackingNumber: "CP123", trackingUrl: "https://track.test/CP123" };
const receipt = receiptEmail(order, items, "maya@x.test");
const shipped = shippedEmail(parcel, order, items, "maya@x.test");

describe("after-order words", () => {
  it("greets people by first name, and by none when it isn't one", () => {
    expect(firstName("MAYA SINGH")).toBe("Maya");
    expect(firstName("maya")).toBe("Maya");
    expect(firstName("Jean-Luc P")).toBe("Jean-Luc");
    expect(firstName("José")).toBe("José");
    expect(firstName("https://spam.test hi")).toBe("");
    expect(firstName(null)).toBe("");
    expect(packingSlipMessage("")).toMatch(/^Thank you\. /);
  });
  it("knows where a shipment is", () => {
    expect(orderSteps({ kind: "printful", status: "submitted" })).toEqual({ labels: ["Order placed", "Being made", "On its way"], current: 1 });
    expect(orderSteps({ kind: "manual", status: "shipped" })).toMatchObject({ current: 2 });
    expect(orderSteps({ kind: "printful", status: "canceled" })).toBeNull();
    expect([deliveryDays("US"), deliveryDays("GB")]).toEqual(["5–10", "10–20"]);
  });
});

describe("order emails", () => {
  it("thanks the customer with their items, photos and totals", () => {
    const html = renderEmailHtml(receipt);
    expect(html).toContain("Thank you, Maya</h1>");
    expect(html).toContain('src="https://shop.test/media/products/hoodie.jpg"');
    expect(html).toContain("Tee &lt;b&gt;");
    expect(html).toContain("Sage / M · Quantity 2");
    expect(html).toContain("Discount (WELCOME-AB2)");
    expect(html).toContain("Arshpreet");
    expect(receipt.text).toContain("2 × Tee <b> (Sage / M)");
    expect(receipt.text).toContain("https://shop.test/orders/tok");
  });
  it("sends tracking and care when it ships", () => {
    const html = renderEmailHtml(shipped);
    expect(html).toContain("It's on its way, Maya</h1>");
    expect(html).toMatch(/href="https:\/\/track.test\/CP123"[^>]*>Track your parcel/);
    expect(html).toContain("/orders/tok#review");
    expect(html).toContain("inside out");
  });
  it("doesn't call hand-shipped wellness orders made to order", () => {
    const w = receiptEmail({ ...order, brand: "wellness" }, [item({ fulfillment: "manual", productTitle: "Shilajit", variantTitle: "30g", unitPriceCents: 4500 })], "a@x.test");
    expect(w.text).toContain("packing it for you by hand");
    expect(renderEmailHtml(w)).not.toMatch(/embroidered|Arshpreet/);
  });
  if (process.env.ORDER_EMAIL_PREVIEW) {
    const dir = process.env.ORDER_EMAIL_PREVIEW;
    mkdirSync(dir, { recursive: true });
    for (const look of ["stone", "night"] as const) {
      writeFileSync(`${dir}/receipt-${look}.html`, renderEmailHtml({ ...receipt, look }));
      writeFileSync(`${dir}/shipped-${look}.html`, renderEmailHtml({ ...shipped, look }));
    }
  }
});
