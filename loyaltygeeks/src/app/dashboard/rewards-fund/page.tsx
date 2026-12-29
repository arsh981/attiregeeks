import Link from "next/link";
import { requireAuth } from "@/lib/auth";
import { formatMoney } from "@/lib/loyalty";
import { getFeatures } from "@/server/features";
import { monthlyReport, monthName, netText } from "@/server/monthly-report";
import { currentMonth, parseMonth, shiftMonth, type FundRow } from "@/server/rewards-fund";
import { Badge, ButtonLink, Card, Empty, PageHeader, Stat, Table, Td } from "@/components/ui";

/** One month by store: new members and sales, then what each store owes the shared rewards fund or is owed. */
export default async function RewardsFundPage({ searchParams }: PageProps<"/dashboard/rewards-fund">) {
  const auth = await requireAuth("manager");
  const now = await currentMonth();
  const asked = parseMonth((await searchParams).month);
  const month = asked && asked <= now ? asked : now;
  const rows = await monthlyReport(auth.org.id, month, auth.locationScope);
  // Only owners can change it.
  const emailOn = auth.role === "owner" ? (await getFeatures(auth.org.id)).monthly_report.enabled : null;
  const money = (cents: number) => formatMoney(cents, auth.org.currency);
  const stores = rows.filter((r) => r.locationId);
  const brand = rows.find((r) => !r.locationId);
  const payIn = rows.reduce((s, r) => s + Math.max(0, r.netCents), 0);
  const payOut = rows.reduce((s, r) => s + Math.max(0, -r.netCents), 0);
  const left = payIn - payOut;
  const mine = auth.locationScope ? stores[0] : undefined;

  return (
    <>
      <PageHeader
        title="Monthly report"
        subtitle="What each store brought in, and what store owners owe each other for rewards."
        actions={
          <div className="flex items-center gap-2">
            <ButtonLink variant="secondary" href={`/dashboard/rewards-fund?month=${shiftMonth(month, -1)}`}>
              Earlier
            </ButtonLink>
            <span className="min-w-32 text-center text-sm font-semibold text-slate-900">{monthName(month)}</span>
            {month < now && (
              <ButtonLink variant="secondary" href={`/dashboard/rewards-fund?month=${shiftMonth(month, 1)}`}>
                Later
              </ButtonLink>
            )}
          </div>
        }
      />

      {month === now && (
        <p className="mb-6 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-inset ring-amber-200">
          This month isn&apos;t over, so these amounts will still change. Settle up once it ends.
        </p>
      )}

      {!auth.locationScope && (
        <div className="mb-6 grid gap-4 sm:grid-cols-3">
          <Stat label="To collect" value={money(payIn)} hint="From everyone who owes the fund" />
          <Stat label="To pay out" value={money(payOut)} hint="To everyone the fund owes" tone="green" />
          <Stat
            label={left < 0 ? "Fund is short" : "Stays in the fund"}
            value={money(Math.abs(left))}
            hint={left < 0 ? "Use money kept from earlier months, or the brand covers it" : "Keep this for points customers haven't used yet"}
            tone="amber"
          />
        </div>
      )}
      {mine && (
        <div className="mb-6">
          <Stat label={mine.name ?? "Your store"} value={netText(mine.netCents, money)} hint={`For ${monthName(month)}`} />
        </div>
      )}

      <Card title="New members and sales" className="mb-6">
        {stores.length === 0 ? (
          <Empty>Add a location to start tracking.</Empty>
        ) : (
          <Table head={["Store", "New members", "Sales"]}>
            {rows.map((r) => (
              <tr key={r.locationId ?? "brand"}>
                <Td>
                  <span className="font-medium text-slate-900">{r.locationId ? r.name : "No store"}</span>{" "}
                  {r.isFranchise && <Badge tone="brand">Franchise</Badge>}
                  {!r.locationId && <div className="text-xs text-slate-500">Joined with the business-wide link, or added by you</div>}
                </Td>
                <Td>{r.newMembers.toLocaleString("en-US")}</Td>
                <Td className="whitespace-nowrap">
                  {r.locationId ? (
                    <>
                      {money(r.salesCents)}
                      <div className="text-xs text-slate-500">
                        {r.sales.toLocaleString("en-US")} {r.sales === 1 ? "sale" : "sales"}
                      </div>
                    </>
                  ) : (
                    "–"
                  )}
                </Td>
              </tr>
            ))}
          </Table>
        )}
        <p className="mt-4 text-xs text-slate-500">
          A new member counts for the store whose sign-up link they used, or where they first bought. Each store&apos;s link is under{" "}
          <Link href="/dashboard/locations" className="font-medium text-brand-600 hover:underline">
            Locations
          </Link>
          .
        </p>
        {emailOn !== null && (
          <p className="mt-2 text-xs text-slate-500">
            {emailOn ? "This report is emailed to owners and managers on the 1st." : "Want this by email on the 1st of each month?"}{" "}
            <Link href="/dashboard/features#monthly_report" className="font-medium text-brand-600 hover:underline">
              {emailOn ? "Change" : "Turn it on"}
            </Link>
          </p>
        )}
      </Card>

      <Card title="Rewards fund">
        <p className="mb-4 text-sm text-slate-600">
          Shares the cost of rewards fairly. Each store pays in for the points it gives and gets back the cost of the rewards it redeems.
        </p>
        {stores.length === 0 ? (
          <Empty>Add a location to start tracking.</Empty>
        ) : (
          <Table head={["Store", "Points given", "Rewards redeemed", "Refunds & changes", "Result"]}>
            {rows.map((r) => (
              <tr key={r.locationId ?? "brand"}>
                <Td>
                  <span className="font-medium text-slate-900">{r.locationId ? r.name : "Brand"}</span>{" "}
                  {r.isFranchise && <Badge tone="brand">Franchise</Badge>}
                  {!r.locationId && <div className="text-xs text-slate-500">Points not tied to a store</div>}
                </Td>
                <Td className="whitespace-nowrap">
                  {money(r.givenCents)}
                  <div className="text-xs text-slate-500">{r.pointsGiven.toLocaleString("en-US")} pts</div>
                </Td>
                <Td className="whitespace-nowrap">
                  {money(r.usedCents)}
                  <div className="text-xs text-slate-500">{r.pointsUsed.toLocaleString("en-US")} pts</div>
                </Td>
                <Td className="whitespace-nowrap">{money(r.adjustCents)}</Td>
                <Td className="whitespace-nowrap">
                  <Result row={r} money={money} />
                </Td>
              </tr>
            ))}
          </Table>
        )}
        <ul className="mt-4 list-disc space-y-1 pl-5 text-xs text-slate-500">
          <li>Points are valued at your lowest reward level on the day they&apos;re given. Changing the levels later doesn&apos;t change recorded amounts.</li>
          <li>Money-off rewards count for the amount taken off. Free items count for the value of the points used.</li>
          {brand && <li>The brand pays for points no store gave, such as welcome bonuses, imported points and automatic bonuses.</li>}
          <li>LoyaltyGeeks doesn&apos;t move this money. Owners pay each other directly.</li>
        </ul>
        {rows.some((r) => r.estimated > 0) && (
          <p className="mt-4 rounded-xl bg-slate-50 px-4 py-3 text-xs text-slate-600 ring-1 ring-inset ring-slate-200">
            Some amounts this month are estimates. They come from points recorded without a value, so they use today&apos;s reward level and will
            change if you change it.
          </p>
        )}
      </Card>
    </>
  );
}

function Result({ row, money }: { row: FundRow; money: (c: number) => string }) {
  return <Badge tone={row.netCents > 0 ? "amber" : row.netCents < 0 ? "green" : "gray"}>{netText(row.netCents, money)}</Badge>;
}
