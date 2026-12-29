import Form from "next/form";
import Link from "next/link";
import { requireAuth } from "@/lib/auth";
import { formatMoney } from "@/lib/loyalty";
import { addDays } from "@/server/business-reports";
import { daysIn, MAX_DAYS, monthBack, parseDay, salesReport, type SaleSource } from "@/server/daily-sales";
import { getLocations } from "@/server/queries";
import { BarChart, Change } from "@/app/admin/reports/parts";
import { Badge, Button, ButtonLink, Card, cx, Empty, Input, PageHeader, Select, Stat, Table, Td } from "@/components/ui";

const SOURCES: [SaleSource, string, string][] = [
  ["in_store", "In store", "Staff scanner, Orders & POS, and Clover sales with a loyalty customer"],
  ["online", "Online orders", "Pickup and delivery from your ordering page"],
  ["clover", "Clover, no loyalty customer", "Rung up on Clover without a customer attached"],
];

const long = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const short = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const dates = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const plain = (d: string) => dates.format(new Date(d));
/** "Dec 15 – 20, 2026" */
const span = (r: { from: string; to: string }) => (r.from === r.to ? short(r.from) : dates.formatRange(new Date(r.from), new Date(r.to)));
const num = (n: number) => n.toLocaleString("en-US");

/** Sales by store for one day or a range of days. One-store logins only see their own store. */
export default async function DailySalesPage({ searchParams }: PageProps<"/dashboard/sales">) {
  const auth = await requireAuth("manager");
  const q = await searchParams;
  const stores = await getLocations(auth);
  const store = auth.locationScope ?? stores.find((s) => s.id === q.store)?.id ?? null;
  // "day" is the link format from before ranges.
  const day = parseDay(q.day);
  const r = await salesReport(auth.org.id, stores, { from: parseDay(q.from) ?? day, to: parseDay(q.to) ?? day }, store);
  const money = (cents: number) => formatMoney(cents, auth.org.currency);
  const href = (from: string, to: string) => `/dashboard/sales?${new URLSearchParams({ from, to, ...(store && !auth.locationScope && { store }) })}`;
  const days = daysIn(r.from, r.to);
  const oneDay = days === 1;
  const soFar = r.to === r.today;
  const later = addDays(r.to, days) > r.today ? r.today : addDays(r.to, days);
  const presets: [string, string][] = [
    ["Today", r.today],
    ["7 days", addDays(r.today, -6)],
    ["14 days", addDays(r.today, -13)],
    ["1 month", monthBack(r.today)],
  ];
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
        subtitle={`${oneDay ? long(r.from) : `${span(r)}, ${days} days`}${soFar ? " (today so far)" : ""}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <ButtonLink variant="secondary" href={href(addDays(r.from, -days), addDays(r.to, -days))}>
              {oneDay ? "Day before" : `${days} days before`}
            </ButtonLink>
            {!soFar && (
              <ButtonLink variant="secondary" href={href(addDays(later, 1 - days), later)}>
                {oneDay ? "Day after" : `${days} days after`}
              </ButtonLink>
            )}
          </div>
        }
      />

      <nav className="mb-3 flex flex-wrap gap-1.5" aria-label="Dates">
        {presets.map(([label, from]) => {
          const on = r.from === from && r.to === r.today;
          return (
            <Link
              key={label}
              href={href(from, r.today)}
              aria-current={on ? "true" : undefined}
              className={cx(
                "rounded-full px-3.5 py-1.5 text-sm font-semibold",
                on ? "bg-brand-600 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50",
              )}
            >
              {label}
            </Link>
          );
        })}
      </nav>
      <Form action="/dashboard/sales" data-search className="mb-6 flex flex-wrap items-center gap-2">
        {/* The keys reset the fields when a link changes the dates. */}
        <label className="flex items-center gap-2 text-sm text-slate-600">
          From
          <Input key={r.from} type="date" name="from" defaultValue={r.from} max={r.today} required className="w-auto!" />
        </label>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          to
          <Input key={r.to} type="date" name="to" defaultValue={r.to} max={r.today} required className="w-auto!" />
        </label>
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
      {r.shortened && (
        <p className="mb-6 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-inset ring-amber-200">
          One report can cover up to {MAX_DAYS} days, so this one starts on {plain(r.from)}.
        </p>
      )}

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Stat
          icon="coins"
          tone="green"
          label="Sales"
          value={money(t.salesCents)}
          hint={
            oneDay && soFar ? (
              `${money(r.before.salesCents)} in all of last ${long(r.from).split(",")[0]}`
            ) : (
              <>
                <Change now={t.salesCents} before={r.before.salesCents} /> against {span(r.before)}
              </>
            )
          }
        />
        <Stat icon="receipt" label="Number of sales" value={num(t.sales)} hint={`${num(r.before.sales)} ${oneDay ? "on" : "in"} ${span(r.before)}`} />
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

      <Card title={oneDay ? `30 days to ${short(r.to)}` : r.weekly ? "Week by week" : "Day by day"} className="mb-6">
        <BarChart
          title={r.weekly ? "Sales per week" : "Sales per day"}
          bars={r.rows.map((d) => ({ label: span(d), value: d.salesCents }))}
          format={money}
          axis={(n) => money(n).replace(/\.00$/, "")}
        />
        <div className="mt-6">
          <Table head={[r.weekly ? "Week" : "Day", "Number", "Sales"]}>
            {r.rows.toReversed().map((d) => (
              <tr key={d.from} className="tabular-nums">
                <Td className={r.weekly ? undefined : "whitespace-nowrap"}>
                  <Link href={href(d.from, d.to)} className="font-medium text-brand-600 hover:underline">
                    {span(d)}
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
