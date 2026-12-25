import Link from "next/link";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireAuth } from "@/lib/auth";
import { formatMoney } from "@/lib/loyalty";
import { getLocations } from "@/server/queries";
import { ACTION_LABELS, STATUS_LABELS, activityByLocation, activityByStaff, activityTotals, listActivity, pendingSales, type StaffAction } from "@/server/staff";
import { Badge, Button, Card, Empty, Flash, PageHeader, Stat, Table, Td, cx } from "@/components/ui";
import { Icon } from "@/components/icons";
import { flashFrom } from "@/lib/forms";
import { approveHeldSale, declineHeldSale, takeBack } from "../counter-actions";

const RANGES = [
  { key: "1", label: "Today" },
  { key: "7", label: "7 days" },
  { key: "30", label: "30 days" },
  { key: "90", label: "90 days" },
];
const TYPES: { key: string; label: string; actions?: StaffAction[] }[] = [
  { key: "", label: "Everything" },
  { key: "points", label: "Points", actions: ["purchase", "visit", "adjust"] },
  { key: "redeem", label: "Redemptions", actions: ["redeem"] },
  { key: "gift", label: "Gift cards", actions: ["gift_sell", "gift_spend"] },
  { key: "credit", label: "Store credit", actions: ["credit_add", "credit_spend"] },
  { key: "review", label: "Review asks", actions: ["review_request"] },
];
const TZ = process.env.BUSINESS_TIME_ZONE || "America/Vancouver";

/** Shift log for owners and managers: who added or redeemed what, where and when, with receipt photos. */
export default async function ActivityPage({ searchParams }: PageProps<"/dashboard/activity">) {
  const auth = await requireAuth("manager");
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const days = Number(RANGES.find((r) => r.key === one("days"))?.key ?? 7);
  const locations = await getLocations(auth);
  const locationId = auth.locationScope ?? (locations.some((l) => l.id === one("location")) ? one("location") : null);
  const type = TYPES.find((t) => t.key === one("type")) ?? TYPES[0]!;
  const team = await db
    .select({ id: schema.users.id, name: schema.users.name })
    .from(schema.memberships)
    .innerJoin(schema.users, eq(schema.users.id, schema.memberships.userId))
    .where(and(eq(schema.memberships.orgId, auth.org.id)));
  const userId = team.some((u) => u.id === one("staff")) ? one("staff") : null;
  const base = { orgId: auth.org.id, days, locationId, userId };
  const [totals, byStaff, byLocation, log, waiting] = await Promise.all([
    activityTotals(base),
    activityByStaff(base),
    activityByLocation(base),
    listActivity({ ...base, actions: type.actions, limit: 200 }),
    pendingSales(auth.org.id, locationId),
  ]);
  const href = (p: Record<string, string | null>) => {
    const q = new URLSearchParams({ days: String(days), location: locationId ?? "", staff: userId ?? "", type: type.key, ...p } as Record<string, string>);
    for (const [k, v] of [...q.entries()]) if (!v) q.delete(k);
    return `/dashboard/activity?${q}`;
  };
  const basePath = process.env.BASE_PATH ?? "";

  return (
    <>
      <PageHeader
        title="Staff activity"
        subtitle="Everything your team does at the counter: points added, check-ins, redemptions, gift cards and store credit. Tap a camera icon to see the receipt."
      />

      <Flash {...flashFrom(sp)} />

      {waiting.length > 0 && (
        <Card className="mb-6" title={`Waiting for your OK (${waiting.length})`}>
          <p className="text-sm text-slate-600">Check each sale against your till. The customer gets no points until you approve it.</p>
          <ul className="mt-3 divide-y divide-slate-100">
            {waiting.map((w) => (
              <li key={w.id} className="flex flex-wrap items-center gap-4 py-4">
                {w.hasReceipt ? (
                  <a href={`${basePath}/api/receipts/${w.id}`} target="_blank" className="shrink-0">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`${basePath}/api/receipts/${w.id}`} alt="Receipt" loading="lazy" className="h-20 w-20 rounded-lg object-cover ring-1 ring-slate-200" />
                  </a>
                ) : (
                  <span className="grid h-20 w-20 shrink-0 place-items-center rounded-lg bg-slate-100 text-center text-xs text-slate-500">No photo</span>
                )}
                <div className="min-w-0 flex-1 basis-56 text-sm">
                  <div className="font-semibold text-slate-900">
                    {formatMoney(w.amountCents, auth.org.currency)} · {w.receiptNo ? `Receipt ${w.receiptNo}` : "No receipt number"}
                  </div>
                  <div className="text-slate-600">
                    {w.customerId ? (
                      <Link href={`/dashboard/customers/${w.customerId}`} className="text-brand-600 hover:underline">
                        {w.customerName ?? "Customer"}
                      </Link>
                    ) : (
                      "Deleted customer"
                    )}{" "}
                    · added by {w.staffName ?? "Removed user"} · {w.locationName ?? "No location"} ·{" "}
                    {w.createdAt.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: TZ })}
                  </div>
                  <div className="mt-1 text-amber-700">{w.holdReason}</div>
                </div>
                <form className="flex gap-2">
                  <input type="hidden" name="id" value={w.id} />
                  <input type="hidden" name="from" value={href({})} />
                  <Button formAction={approveHeldSale}>Approve</Button>
                  <Button variant="secondary" formAction={declineHeldSale}>
                    Decline
                  </Button>
                </form>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="mb-6 flex flex-wrap items-center gap-2">
        <Pills items={RANGES.map((r) => ({ label: r.label, href: href({ days: r.key }), on: Number(r.key) === days }))} />
        {!auth.locationScope && locations.length > 1 && (
          <Pills
            items={[{ label: "All locations", href: href({ location: null }), on: !locationId }, ...locations.map((l) => ({ label: l.name, href: href({ location: l.id }), on: l.id === locationId }))]}
          />
        )}
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Points given" value={totals.pointsGiven.toLocaleString()} hint={`${totals.purchases} purchases · ${totals.visits} check-ins`} icon="sparkle" />
        <Stat label="Sales logged" value={formatMoney(totals.salesCents, auth.org.currency)} hint={`${pct(totals.receipts, totals.purchases + totals.visits)} with a receipt photo`} icon="receipt" tone="green" />
        <Stat label="Rewards redeemed" value={totals.redeems.toLocaleString()} hint={`${totals.pointsRedeemed.toLocaleString()} points`} icon="gift" tone="amber" />
        <Stat
          label="Gift cards"
          value={formatMoney(totals.giftSoldCents, auth.org.currency)}
          hint={`sold · ${formatMoney(totals.giftSpentCents, auth.org.currency)} spent · ${totals.reviewAsks} review asks`}
          icon="card"
          tone="sky"
        />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card title="By team member">
          {byStaff.length === 0 ? (
            <Empty>No counter activity in this period.</Empty>
          ) : (
            <Table head={["Team member", "Actions", "Points", "Sales", "Receipts"]}>
              {byStaff.map((r) => (
                <tr key={r.userId ?? "none"}>
                  <Td>
                    <Link href={href({ staff: r.userId })} className={cx("font-medium hover:text-brand-600", r.userId === userId && "text-brand-600")}>
                      {r.name ?? "Removed user"}
                    </Link>
                  </Td>
                  <Td>{r.actions}</Td>
                  <Td>+{r.pointsGiven.toLocaleString()}</Td>
                  <Td>{formatMoney(r.salesCents, auth.org.currency)}</Td>
                  <Td>{pct(r.receipts, r.purchases + r.visits)}</Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
        <Card title="By location">
          {byLocation.length === 0 ? (
            <Empty>No counter activity in this period.</Empty>
          ) : (
            <div className="space-y-3">
              {byLocation.map((r) => {
                const max = Math.max(...byLocation.map((x) => x.salesCents), 1);
                return (
                  <div key={r.locationId ?? "none"}>
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-medium text-slate-900">{r.name ?? "No location"}</span>
                      <span className="text-slate-500">
                        {formatMoney(r.salesCents, auth.org.currency)} · {r.purchases + r.visits} visits · +{r.pointsGiven.toLocaleString()} pts
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100">
                      <div className="bg-brand-gradient h-full rounded-full" style={{ width: `${Math.max(2, (r.salesCents / max) * 100)}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>

      <Card
        className="mt-6"
        title="Shift log"
        actions={
          userId ? (
            <Link href={href({ staff: null })} className="text-sm text-brand-600">
              Show everyone
            </Link>
          ) : undefined
        }
      >
        <div className="mb-4 flex flex-wrap gap-1.5">
          {TYPES.map((t) => (
            <Link
              key={t.key}
              href={href({ type: t.key })}
              className={cx("rounded-full px-3 py-1 text-xs font-medium", t.key === type.key ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200")}
            >
              {t.label}
            </Link>
          ))}
        </div>
        {log.length === 0 ? (
          <Empty>Nothing here yet. Staff actions from the scanner show up as they happen.</Empty>
        ) : (
          <Table head={["When", "What", "Customer", "Team member", "Location", "Amount", "Receipt", ""]}>
            {log.map((a) => (
              <tr key={a.id}>
                <Td className="whitespace-nowrap text-slate-500">
                  {a.createdAt.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: TZ })}
                </Td>
                <Td>
                  <span className="font-medium text-slate-900">{ACTION_LABELS[a.action]}</span>
                  {a.offline && (
                    <span className="ml-1.5">
                      <Badge tone="amber">offline</Badge>
                    </span>
                  )}
                  {a.status !== "done" && (
                    <span className="ml-1.5">
                      <Badge tone="amber">{STATUS_LABELS[a.status]}</Badge>
                    </span>
                  )}
                  {a.receiptNo && <div className="text-xs text-slate-500">Receipt {a.receiptNo}</div>}
                  {a.note && <div className="text-xs text-slate-500">{a.note}</div>}
                </Td>
                <Td>
                  {a.customerId ? (
                    <Link href={`/dashboard/customers/${a.customerId}`} className="text-brand-600 hover:underline">
                      {a.customerName ?? "Customer"}
                    </Link>
                  ) : (
                    "—"
                  )}
                </Td>
                <Td>{a.staffName ?? "—"}</Td>
                <Td>{a.locationName ?? "—"}</Td>
                <Td className="whitespace-nowrap">
                  {a.points !== 0 && <div className={a.status === "reversed" ? "text-slate-400 line-through" : a.points < 0 ? "text-rose-600" : "text-emerald-600"}>{`${a.points > 0 ? "+" : ""}${a.points.toLocaleString()} pts`}</div>}
                  {a.amountCents !== 0 && <div className="text-slate-500">{formatMoney(a.amountCents, auth.org.currency)}</div>}
                </Td>
                <Td>
                  {a.hasReceipt ? (
                    <a href={`${basePath}/api/receipts/${a.id}`} target="_blank" className="group block w-14">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={`${basePath}/api/receipts/${a.id}`}
                        alt="Receipt"
                        loading="lazy"
                        className="h-14 w-14 rounded-lg object-cover ring-1 ring-slate-200 transition group-hover:ring-brand-400"
                      />
                    </a>
                  ) : (
                    <Icon name="minus" className="h-4 w-4 text-slate-300" />
                  )}
                </Td>
                <Td>
                  {a.status === "done" && (a.action === "purchase" || a.action === "visit") && (
                    <form action={takeBack}>
                      <input type="hidden" name="id" value={a.id} />
                      <input type="hidden" name="from" value={href({})} />
                      <Button variant="secondary" className="whitespace-nowrap">
                        Take back
                      </Button>
                    </form>
                  )}
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </>
  );
}

function pct(n: number, of: number) {
  return of ? `${Math.round((n / of) * 100)}%` : "—";
}

function Pills({ items }: { items: { label: string; href: string; on: boolean }[] }) {
  return (
    <div className="flex flex-wrap rounded-xl bg-white p-1 shadow-card ring-1 ring-slate-900/5">
      {items.map((i) => (
        <Link
          key={i.label + i.href}
          href={i.href}
          className={cx("rounded-lg px-3 py-1.5 text-sm font-medium transition", i.on ? "bg-brand-600 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100")}
        >
          {i.label}
        </Link>
      ))}
    </div>
  );
}
