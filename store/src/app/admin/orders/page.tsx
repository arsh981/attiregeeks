import Link from "next/link";
import { requireAdmin } from "@/lib/admin-auth";
import { formatMoney } from "@/lib/money";
import { adminTimeZone } from "@/server/admin-stats";
import { ORDER_TABS, orderTabCounts, parseOrderFilters, searchOrders, type OrderFilters, type OrderTab } from "@/server/admin-lists";
import { Badge, Card, EmptyState, FulfilmentBadge, PageHeader, Tabs, secondaryButtonClass, tableClass, theadClass } from "../_ui/kit";
import { Icon } from "../_ui/icons";
import { inputClass } from "../input-class";

export const metadata = { title: "Orders", robots: { index: false } };

function query(f: OrderFilters, over: Partial<OrderFilters> = {}) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...f, ...over })) if (v) p.set(k, String(v));
  return p.toString();
}

export default async function AdminOrders({ searchParams }: PageProps<"/admin/orders">) {
  await requireAdmin();
  const f = parseOrderFilters(await searchParams);
  const [{ orders, fulfillments }, counts] = await Promise.all([searchOrders(f), orderTabCounts()]);
  const tz = adminTimeZone();
  const filtered = !!(f.q || f.from || f.to);
  const totals = orders.reduce<Record<string, number>>((m, o) => (o.paymentStatus === "paid" ? { ...m, [o.currency]: (m[o.currency] ?? 0) + o.totalCents } : m), {});

  return (
    <>
      <PageHeader
        title="Orders"
        description="Every paid order. Printful orders are sent automatically; hand-shipped items wait under “To ship by hand”."
        actions={
          <a href={`/admin/orders/export?${query(f)}`} className={secondaryButtonClass}>
            <Icon name="download" className="size-4" /> Export CSV
          </a>
        }
      />
      <Tabs
        active={f.tab}
        items={(Object.keys(ORDER_TABS) as OrderTab[]).map((k) => ({ key: k, label: ORDER_TABS[k], href: `/admin/orders?${query(f, { tab: k })}`, count: counts[k] }))}
      />

      <Card padded={false} className="mt-4">
        <form className="flex flex-wrap items-end gap-3 border-b border-black/[0.06] p-4">
          <input type="hidden" name="tab" value={f.tab} />
          <label className="relative min-w-56 flex-1">
            <span className="sr-only">Search</span>
            <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-neutral-400" />
            <input name="q" defaultValue={f.q} placeholder="Order number, name, email or city" className={`${inputClass} pl-9`} />
          </label>
          <label className="text-xs text-neutral-500">
            From
            <input type="date" name="from" defaultValue={f.from} className={`${inputClass} mt-1 w-40`} />
          </label>
          <label className="text-xs text-neutral-500">
            To
            <input type="date" name="to" defaultValue={f.to} className={`${inputClass} mt-1 w-40`} />
          </label>
          <button className="rounded-xl bg-ink px-4 py-2 text-sm font-semibold text-white hover:bg-black/80">Filter</button>
          {filtered && (
            <Link href={`/admin/orders?tab=${f.tab}`} className="px-2 py-2 text-sm text-neutral-500 hover:text-ink">
              Clear
            </Link>
          )}
        </form>

        {!orders.length ? (
          <EmptyState icon={f.tab === "ship" || f.tab === "attention" ? "check" : "orders"} title={filtered ? "No orders match" : f.tab === "ship" ? "Nothing waiting to ship" : f.tab === "attention" ? "No Printful problems" : "No orders here yet"}>
            {filtered ? "Try a different search or dates." : undefined}
          </EmptyState>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className={tableClass}>
                <thead className={theadClass}>
                  <tr>
                    <th className="px-5 py-2.5">Order</th>
                    <th className="px-3">Customer</th>
                    <th className="px-3">Ship to</th>
                    <th className="px-3">Status</th>
                    <th className="px-5 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/[0.06]">
                  {orders.map((o) => (
                    <tr key={o.number} className="hover:bg-neutral-50">
                      <td className="px-5 py-3">
                        <Link href={`/admin/orders/${o.number}`} className="font-semibold hover:underline">
                          #{o.number}
                        </Link>
                        <div className="text-xs text-neutral-500">{o.paidAt?.toLocaleString("en-CA", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: tz })}</div>
                      </td>
                      <td className="px-3">
                        <div className="max-w-52 truncate">{o.shippingAddress?.name ?? "—"}</div>
                        <div className="max-w-52 truncate text-xs text-neutral-500">{o.email}</div>
                      </td>
                      <td className="px-3 text-neutral-700">{o.shippingAddress ? `${o.shippingAddress.city}, ${o.shippingAddress.country}` : o.shippingCountry}</td>
                      <td className="px-3">
                        <div className="flex flex-wrap gap-1">
                          {o.paymentStatus === "refunded" && <Badge>Refunded</Badge>}
                          {fulfillments
                            .filter((x) => x.orderNumber === o.number)
                            .map((x) => (
                              <FulfilmentBadge key={x.id} kind={x.kind} status={x.status} />
                            ))}
                        </div>
                      </td>
                      <td className="px-5 text-right font-medium tabular-nums">{formatMoney(o.totalCents, o.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap justify-between gap-2 border-t border-black/[0.06] px-5 py-3 text-xs text-neutral-500">
              <span>
                {orders.length} order{orders.length === 1 ? "" : "s"}
                {orders.length === 200 ? " (showing the newest 200; narrow the dates to see older ones)" : ""}
              </span>
              <span>
                Paid total:{" "}
                {Object.entries(totals)
                  .map(([c, v]) => formatMoney(v, c))
                  .join(" + ") || "—"}
              </span>
            </div>
          </>
        )}
      </Card>
    </>
  );
}
