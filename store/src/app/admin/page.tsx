import Link from "next/link";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireAdmin } from "@/lib/admin-auth";
import { formatMoney } from "@/lib/money";
import { AdminNav } from "./nav";

export const metadata = { title: "Orders", robots: { index: false } };

const TABS = {
  ship: "To ship by hand",
  attention: "Printful problems",
  all: "All paid orders",
} as const;

export default async function AdminOrders({ searchParams }: PageProps<"/admin">) {
  await requireAdmin();
  const { tab: rawTab } = await searchParams;
  const tab = (typeof rawTab === "string" && rawTab in TABS ? rawTab : "ship") as keyof typeof TABS;

  const counts = {
    ship: await countFulfillments("manual", ["pending"]),
    attention: await countFulfillments("printful", ["failed", "on_hold"]),
  };

  let numbers: number[] | null = null;
  if (tab === "ship") numbers = await orderNumbersWith("manual", ["pending"]);
  if (tab === "attention") numbers = await orderNumbersWith("printful", ["failed", "on_hold"]);

  const orders =
    numbers && !numbers.length
      ? []
      : await db
          .select()
          .from(schema.orders)
          .where(and(inArray(schema.orders.paymentStatus, ["paid", "refunded"]), numbers ? inArray(schema.orders.number, numbers) : undefined))
          .orderBy(tab === "ship" ? schema.orders.number : desc(schema.orders.number))
          .limit(200);
  const fulfillments = orders.length
    ? await db.select().from(schema.fulfillments).where(inArray(schema.fulfillments.orderNumber, orders.map((o) => o.number)))
    : [];

  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      <AdminNav active="/admin" />
      <div className="mb-6 flex flex-wrap gap-2">
        {(Object.keys(TABS) as (keyof typeof TABS)[]).map((k) => (
          <Link key={k} href={`/admin?tab=${k}`} className={`rounded-full border px-4 py-1.5 text-sm ${k === tab ? "border-ink bg-ink text-white" : "border-black/10"}`}>
            {TABS[k]}
            {k !== "all" && counts[k] > 0 && <span className="ml-2 rounded-full bg-accent-400 px-2 text-xs text-ink">{counts[k]}</span>}
          </Link>
        ))}
      </div>
      {!orders.length ? (
        <p className="py-12 text-center text-neutral-500">{tab === "ship" ? "Nothing waiting to ship. 🎉" : tab === "attention" ? "No Printful problems." : "No orders yet."}</p>
      ) : (
        <table className="w-full text-left text-sm">
          <thead className="text-neutral-500">
            <tr>
              <th className="py-2">Order</th>
              <th>Customer</th>
              <th>Ship to</th>
              <th>Total</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-black/5">
            {orders.map((o) => (
              <tr key={o.number}>
                <td className="py-3">
                  <Link href={`/admin/orders/${o.number}`} className="font-semibold underline">
                    #{o.number}
                  </Link>
                  <div className="text-xs text-neutral-500">{o.paidAt?.toLocaleDateString("en-CA")}</div>
                </td>
                <td>{o.shippingAddress?.name ?? o.email}</td>
                <td>{o.shippingAddress ? `${o.shippingAddress.city}, ${o.shippingAddress.country}` : o.shippingCountry}</td>
                <td>{formatMoney(o.totalCents, o.currency)}</td>
                <td className="space-x-1">
                  {o.paymentStatus === "refunded" && <span className="rounded bg-neutral-200 px-2 py-0.5 text-xs">refunded</span>}
                  {fulfillments
                    .filter((f) => f.orderNumber === o.number)
                    .map((f) => (
                      <span key={f.id} className={`rounded px-2 py-0.5 text-xs ${f.status === "shipped" ? "bg-green-100" : f.status === "failed" || f.status === "on_hold" ? "bg-red-100" : "bg-amber-100"}`}>
                        {f.kind === "manual" ? "by hand" : "Printful"}: {f.status.replace("_", " ")}
                      </span>
                    ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

type Kind = (typeof schema.FULFILLMENT_KINDS)[number];
type Status = (typeof schema.FULFILLMENT_STATUSES)[number];

async function orderNumbersWith(kind: Kind, statuses: Status[]) {
  const rows = await db
    .select({ n: schema.fulfillments.orderNumber })
    .from(schema.fulfillments)
    .where(and(eq(schema.fulfillments.kind, kind), inArray(schema.fulfillments.status, statuses)));
  return rows.map((r) => r.n);
}

async function countFulfillments(kind: Kind, statuses: Status[]) {
  return (await orderNumbersWith(kind, statuses)).length;
}
