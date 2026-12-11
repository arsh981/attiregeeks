import Link from "next/link";
import { Icon } from "@/components/icons";
import { Button, Card, Empty, Flash, Input, PageHeader, Stat, Table, Td } from "@/components/ui";
import { requireSuperAdmin } from "@/lib/auth";
import { flashFrom } from "@/lib/forms";
import { formatMoney } from "@/lib/loyalty";
import { getPlatformStats, listStores } from "@/server/admin";
import { deleteStore, openStore } from "../actions";

const day = (d: Date | string | null) =>
  d ? new Date(d).toLocaleDateString("en-CA", { year: "numeric", month: "short", day: "numeric" }) : "—";

export default async function AdminHome({ searchParams }: PageProps<"/admin">) {
  await requireSuperAdmin();
  const sp = await searchParams;
  const flash = flashFrom(sp);
  const q = typeof sp.q === "string" ? sp.q : "";
  const [stats, stores] = await Promise.all([getPlatformStats(), listStores(q)]);

  return (
    <>
      <PageHeader title="All businesses" subtitle="Every store on LoyaltyGeeks, in one place." />
      <Flash {...flash} />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat icon="home" label="Businesses" value={stats.stores} hint={`${stats.newStores} new this week · ${stats.locations} locations`} />
        <Stat icon="users" tone="sky" label="Customers" value={stats.customers.toLocaleString()} hint="Across every business" />
        <Stat icon="bag" tone="green" label="Orders" value={stats.orders.toLocaleString()} hint={`${stats.ordersWeek} in the last 7 days`} />
        <Stat icon="coins" tone="amber" label="Total sales" value={formatMoney(stats.salesCents)} hint="All stores, all time" />
      </div>

      <Card
        className="mt-6"
        title={`Businesses (${stores.length})`}
        actions={
          <form className="flex gap-2">
            <Input name="q" defaultValue={q} placeholder="Search name, link or owner email" className="w-64" />
            <Button variant="secondary">Search</Button>
            {q && (
              <Link href="/admin" className="self-center text-sm text-slate-500 hover:text-slate-800">
                Clear
              </Link>
            )}
          </form>
        }
      >
        {stores.length === 0 ? (
          <Empty>{q ? "No businesses match that search." : "No businesses have signed up yet."}</Empty>
        ) : (
          <Table head={["Business", "Owner", "Locations", "Customers", "Orders", "Sales", "Joined", ""]}>
            {stores.map((s) => (
              <tr key={s.id}>
                <Td>
                  <div className="font-semibold text-slate-900">{s.name}</div>
                  <div className="text-xs text-slate-500">/s/{s.slug}</div>
                </Td>
                <Td>
                  <div>{s.ownerName ?? "—"}</div>
                  <div className="text-xs text-slate-500">{s.ownerEmail ?? "No owner"}</div>
                </Td>
                <Td className="tabular-nums">{s.locations}</Td>
                <Td className="tabular-nums">{s.customers}</Td>
                <Td className="tabular-nums">
                  {s.orders}
                  {s.lastOrderAt && <div className="text-xs text-slate-500">last {day(s.lastOrderAt)}</div>}
                </Td>
                <Td className="tabular-nums">{formatMoney(s.salesCents, s.currency.toUpperCase())}</Td>
                <Td className="whitespace-nowrap">{day(s.createdAt)}</Td>
                <Td>
                  <div className="flex items-center justify-end gap-2">
                    <form action={openStore}>
                      <input type="hidden" name="orgId" value={s.id} />
                      <Button className="whitespace-nowrap px-3 py-1.5 text-xs">Open dashboard</Button>
                    </form>
                    <Link
                      href={`/s/${s.slug}`}
                      target="_blank"
                      className="rounded-lg p-1.5 text-slate-500 ring-1 ring-slate-200 hover:text-brand-700"
                      aria-label={`Open ${s.name}'s ordering page`}
                      title="Ordering page"
                    >
                      <Icon name="external" className="h-4 w-4" />
                    </Link>
                    <details className="relative">
                      <summary className="cursor-pointer list-none rounded-lg px-2 py-1.5 text-xs font-medium text-red-600 ring-1 ring-red-200 hover:bg-red-50">
                        Delete
                      </summary>
                      <form
                        action={deleteStore}
                        className="absolute right-0 z-20 mt-2 w-72 space-y-2 rounded-xl bg-white p-4 text-left shadow-xl ring-1 ring-slate-200"
                      >
                        <p className="text-xs text-slate-600">
                          This permanently deletes <b>{s.name}</b> with all its locations, customers, orders and menu. Type the name to confirm.
                        </p>
                        <input type="hidden" name="orgId" value={s.id} />
                        <Input name="confirm" placeholder={s.name} required autoComplete="off" />
                        <Button variant="danger" className="w-full">
                          Delete forever
                        </Button>
                      </form>
                    </details>
                  </div>
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </>
  );
}
