import type { NextRequest } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { csvCell, parseOrderFilters, searchOrders } from "@/server/admin-lists";

/** CSV of the orders the Orders page is showing (same tab, search and dates). */
export async function GET(req: NextRequest) {
  if (!(await isAdmin())) return new Response("Not signed in", { status: 401 });
  const f = parseOrderFilters(Object.fromEntries(req.nextUrl.searchParams));
  const { orders, fulfillments } = await searchOrders(f, 5000);
  const head = ["Order", "Paid at", "Status", "Email", "Name", "City", "Region", "Country", "Currency", "Subtotal", "Discount", "Discount code", "Shipping", "Total", "Customer paid", "Fulfilment", "Tracking"];
  const lines = orders.map((o) => {
    const fs = fulfillments.filter((x) => x.orderNumber === o.number);
    return [
      o.number,
      o.paidAt?.toISOString() ?? "",
      o.paymentStatus,
      o.email,
      o.shippingAddress?.name,
      o.shippingAddress?.city,
      o.shippingAddress?.state ?? o.shippingState,
      o.shippingAddress?.country ?? o.shippingCountry,
      o.currency.toUpperCase(),
      (o.subtotalCents / 100).toFixed(2),
      (o.discountCents / 100).toFixed(2),
      o.discountCode ?? "",
      (o.shippingCents / 100).toFixed(2),
      (o.totalCents / 100).toFixed(2),
      o.paidAmount && o.paidCurrency ? `${(o.paidAmount / 100).toFixed(2)} ${o.paidCurrency.toUpperCase()}` : "",
      fs.map((x) => `${x.kind}: ${x.status}`).join("; "),
      fs.map((x) => x.trackingNumber).filter(Boolean).join("; "),
    ]
      .map(csvCell)
      .join(",");
  });
  return new Response([head.map(csvCell).join(","), ...lines].join("\r\n") + "\r\n", {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="orders-${f.tab}-${new Date().toISOString().slice(0, 10)}.csv"`,
      "cache-control": "no-store",
    },
  });
}
