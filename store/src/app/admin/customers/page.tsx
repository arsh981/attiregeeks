import Link from "next/link";
import { requireAdmin } from "@/lib/admin-auth";
import { formatMoney } from "@/lib/money";
import { storeCurrency } from "@/server/config";
import { customersForAdmin } from "@/server/admin-lists";
import { adminTimeZone } from "@/server/admin-stats";
import { inputClass } from "../input-class";
import { Badge, Card, EmptyState, PageHeader, StatCard, tableClass, theadClass } from "../_ui/kit";
import { Icon } from "../_ui/icons";

export const metadata = { title: "Customers", robots: { index: false } };

export default async function AdminCustomers({ searchParams }: PageProps<"/admin/customers">) {
  await requireAdmin();
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const [rows, all] = await Promise.all([customersForAdmin(q), q ? customersForAdmin() : null]);
  const everyone = all ?? rows;
  const currency = storeCurrency();
  const tz = adminTimeZone();
  const date = (d: Date | null) => d?.toLocaleDateString("en-CA", { year: "numeric", month: "short", day: "numeric", timeZone: tz }) ?? "—";
  const buyers = everyone.filter((r) => r.orders > 0);
  const repeat = buyers.filter((r) => r.orders > 1).length;
  const spent = buyers.reduce((s, r) => s + r.spentCents, 0);

  return (
    <>
      <PageHeader title="Customers" description="Everyone with an account, plus guests who ordered without one. Best customers first." />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Accounts" value={everyone.filter((r) => r.account).length} icon="customers" />
        <StatCard label="Have ordered" value={buyers.length} sub={`${repeat} ordered more than once`} icon="orders" />
        <StatCard label="Average spend" value={formatMoney(buyers.length ? Math.round(spent / buyers.length) : 0, currency)} sub="per customer who ordered" icon="products" />
        <StatCard label="Said yes to emails" value={everyone.filter((r) => r.marketing).length} sub="offers and reminders" icon="subscribers" />
      </div>

      <Card padded={false} className="mt-6">
        <form className="flex items-center gap-3 border-b border-black/[0.06] p-4">
          <label className="relative flex-1">
            <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-neutral-400" />
            <input name="q" defaultValue={q} placeholder="Search by name or email" className={`${inputClass} pl-9`} aria-label="Search customers" />
          </label>
          {q && (
            <Link href="/admin/customers" className="text-sm text-neutral-500 hover:text-ink">
              Clear
            </Link>
          )}
        </form>
        {rows.length ? (
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead className={theadClass}>
                <tr>
                  <th className="px-5 py-2.5">Customer</th>
                  <th className="px-3">Account</th>
                  <th className="px-3">Country</th>
                  <th className="px-3">Orders</th>
                  <th className="px-3">Last order</th>
                  <th className="px-5 text-right">Spent</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.06]">
                {rows.map((r) => (
                  <tr key={r.email} className="hover:bg-neutral-50">
                    <td className="px-5 py-3">
                      <div className="font-medium">{r.name ?? "—"}</div>
                      <Link href={`/admin/orders?q=${encodeURIComponent(r.email)}`} className="text-xs text-neutral-500 hover:underline">
                        {r.email}
                      </Link>
                    </td>
                    <td className="px-3">
                      <div className="flex flex-wrap gap-1">
                        {r.account ? <Badge tone="blue">{r.account === "google" ? "Google" : r.account === "both" ? "Google + password" : "Password"}</Badge> : <Badge>Guest</Badge>}
                        {r.marketing && <Badge tone="green">Emails OK</Badge>}
                      </div>
                      {r.joined && <div className="mt-1 text-xs text-neutral-500">Joined {date(r.joined)}</div>}
                    </td>
                    <td className="px-3 text-neutral-700">{r.country ?? "—"}</td>
                    <td className="px-3 tabular-nums">{r.orders}</td>
                    <td className="px-3 text-neutral-700">{date(r.lastOrder)}</td>
                    <td className="px-5 text-right font-medium tabular-nums">{formatMoney(r.spentCents, currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon="customers" title={q ? "No customers match" : "No customers yet"}>
            {q ? "Try another name or email." : "Customers appear when someone makes an account or places an order."}
          </EmptyState>
        )}
      </Card>
    </>
  );
}
