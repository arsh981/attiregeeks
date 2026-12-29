import Form from "next/form";
import Link from "next/link";
import { requireAuth } from "@/lib/auth";
import { formatMoney } from "@/lib/loyalty";
import { addDays } from "@/server/business-reports";
import { dailySales, parseDay, type SaleSource } from "@/server/daily-sales";
import { getLocations } from "@/server/queries";
import { BarChart, Change } from "@/app/admin/reports/parts";
import { Badge, Button, ButtonLink, Card, Empty, Input, PageHeader, Select, Stat, Table, Td } from "@/components/ui";

const SOURCES: [SaleSource, string, string][] = [
  ["in_store", "In store", "Staff scanner, Orders & POS, and Clover sales with a loyalty customer"],
  ["online", "Online orders", "Pickup and delivery from your ordering page"],
  ["clover", "Clover, no loyalty customer", "Rung up on Clover without a customer attached"],
];

const long = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const short = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const num = (n: number) => n.toLocaleString("en-US");

/** One day's sales by store, with the 30 days up to it. One-store logins only see their own store. */
export default async function DailySalesPage({ searchParams }: PageProps<"/dashboard/sales">) {
  const auth = await requireAuth("manager");
  const q = await searchParams;
  const stores = await getLocations(auth);
  const store = auth.locationScope ?? stores.find((s) => s.id === q.store)?.id ?? null;
  const r = await dailySales(auth.org.id, stores, parseDay(q.day), store);
  const money = (cents: number) => formatMoney(cents, auth.org.currency);
  const href = (day: string) => `/dashboard/sales?${new URLSearchParams({ day, ...(store && !auth.locationScope && { store }) })}`;
  const isToday = r.day === r.today;
  const t = r.total;
  const extras: [string, number][] = [
    ["Tax", t.taxCents],
    ["Tips", t.tipCents],
    ["Delivery fees", t.deliveryCents],
    ["Rewards taken off", t.discountCents],
  ];

  return (
    <>
      <PageHeader
        title="Daily sales"
        subtitle={`${long(r.day)}${isToday ? " (today so far)" : ""}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <ButtonLink variant="secondary" href={href(addDays(r.day, -1))}>
              Day before
            </ButtonLink>
            {!isToday && (
              <>
                <ButtonLink variant="secondary" href={href(addDays(r.day, 1))}>
                  Day after
                </ButtonLink>
                <ButtonLink variant="secondary" href={href(r.today)}>
                  Today
                </ButtonLink>
              </>
            )}
          </div>
        }
      />

      <Form action="/dashboard/sales" data-search className="mb-6 flex flex-wrap items-center gap-2">
        {/* The key resets the field when a link changes the day. */}
        <Input key={r.day} type="date" name="day" defaultValue={r.day} max={r.today} required aria-label="Day" className="w-auto!" />
        {!auth.locationScope && stores.length > 1 && (
          <Select key={store} name="store" defaultValue={store ?? ""} aria-label="Store" className="w-auto!">
            <option value="">All stores</option>
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        )}
        <Button variant="secondary">Show</Button>
      </Form>

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Stat
          icon="coins"
          tone="green"
          label="Sales"
          value={money(t.salesCents)}
          hint={
            isToday ? (
              `${money(r.weekBefore.salesCents)} in all of last ${long(r.day).split(",")[0]}`
            ) : (
              <>
                <Change now={t.salesCents} before={r.weekBefore.salesCents} /> against {short(addDays(r.day, -7))}
              </>
            )
          }
        />
        <Stat icon="receipt" label="Number of sales" value={num(t.sales)} hint={`${num(r.weekBefore.sales)} on ${short(addDays(r.day, -7))}`} />
        <Stat icon="bag" tone="sky" label="Average sale" value={t.sales ? money(Math.round(t.salesCents / t.sales)) : "–"} />
      </div>

      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <Card title="By store" className="min-w-0">
          {r.stores.length === 0 ? (
            <Empty>Add a location to start tracking.</Empty>
          ) : (
            <Table head={["Store", "Number", "Sales"]}>
              {r.stores.map((s) => (
                <tr key={s.id} className="tabular-nums">
                  <Td>
                    <span className="font-medium text-slate-900">{s.name}</span> {s.isFranchise && <Badge tone="brand">Franchise</Badge>}
                  </Td>
                  <Td>{num(s.sales)}</Td>
                  <Td className="whitespace-nowrap">{money(s.salesCents)}</Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
        <Card title="How they were sold" className="min-w-0">
          <Table head={["Type", "Number", "Sales"]}>
            {SOURCES.map(([key, label, hint]) => (
              <tr key={key} className="tabular-nums">
                <Td>
                  <span className="font-medium text-slate-900">{label}</span>
                  <div className="text-xs text-slate-500">{hint}</div>
                </Td>
                <Td>{num(r.bySource[key].sales)}</Td>
                <Td className="whitespace-nowrap">{money(r.bySource[key].salesCents)}</Td>
              </tr>
            ))}
          </Table>
          <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
            {extras.map(([label, cents]) => (
              <div key={label} className="flex justify-between gap-2">
                <dt className="text-slate-500">{label}</dt>
                <dd className="font-medium tabular-nums text-slate-900">{money(cents)}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-2 text-xs text-slate-500">
            Tax, tips and delivery fees are for online orders and are part of the sales above. Rewards are already taken off.
          </p>
        </Card>
      </div>

      <Card title={`30 days to ${short(r.day)}`} className="mb-6">
        <BarChart
          title="Sales per day"
          bars={r.days.map((d) => ({ label: short(d.day), value: d.salesCents }))}
          format={money}
          axis={(n) => money(n).replace(/\.00$/, "")}
        />
        <div className="mt-6">
          <Table head={["Day", "Number", "Sales"]}>
            {r.days.toReversed().map((d) => (
              <tr key={d.day} className="tabular-nums">
                <Td className="whitespace-nowrap">
                  <Link href={href(d.day)} className="font-medium text-brand-600 hover:underline">
                    {short(d.day)}
                  </Link>
                </Td>
                <Td>{num(d.sales)}</Td>
                <Td className="whitespace-nowrap">{money(d.salesCents)}</Td>
              </tr>
            ))}
          </Table>
        </div>
      </Card>

      <Card title="What's counted">
        <ul className="list-disc space-y-1 pl-5 text-sm text-slate-600">
          <li>
            Only sales LoyaltyGeeks knows about: online orders, sales staff enter in the scanner or Orders &amp; POS, and sales from a connected Clover.
            Anything rung up only on another till isn&apos;t here.
          </li>
          <li>Clover amounts are before tax and tips. Sales staff enter count as the amount they typed.</li>
          <li>If staff also enter a Clover sale in the scanner, it counts twice.</li>
          <li>Cancelled, refunded and unpaid card orders are left out. A refund lowers the day of the sale, not the day of the refund.</li>
          <li>Each day runs from midnight to midnight at that store.</li>
          <li>The Monthly report leaves out Clover sales with no loyalty customer, so its total can be lower.</li>
        </ul>
      </Card>
    </>
  );
}
