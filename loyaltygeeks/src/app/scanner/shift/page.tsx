import Link from "next/link";
import { Suspense } from "react";
import { Icon, type IconName } from "@/components/icons";
import { cx } from "@/components/ui";
import { formatMoney } from "@/lib/loyalty";
import { ACTION_LABELS, STATUS_LABELS, activityByStaff, activityTotals, listActivity, type StaffAction } from "@/server/staff";
import { scannerContext } from "../auth";
import { Loading, ScannerFrame } from "../shell";
import { LogoutButton } from "../ui";
import { scannerLogout } from "../actions";

const ICONS: Record<StaffAction, IconName> = {
  purchase: "receipt",
  visit: "tap",
  redeem: "gift",
  gift_sell: "card",
  gift_spend: "card",
  credit_add: "wallet",
  credit_spend: "wallet",
  review_request: "star",
  adjust: "sparkle",
  offer_use: "message",
  stamp_redeem: "check",
  vip_sell: "star",
};

async function Shift({ searchParams }: PageProps<"/scanner/shift">) {
  const ctx = await scannerContext("/scanner/shift");
  const sp = await searchParams;
  const days = sp.range === "week" ? 7 : 1;
  const team = ctx.isManager && sp.who === "team";
  const base = process.env.BASE_PATH ?? "";
  const filter = { orgId: ctx.auth.org.id, days, ...(team ? { locationId: ctx.location.id } : { userId: ctx.auth.user.id }) };
  const [totals, log, people] = await Promise.all([
    activityTotals(filter),
    listActivity({ ...filter, limit: 60 }),
    team ? activityByStaff(filter) : Promise.resolve([]),
  ]);
  const q = (p: Record<string, string>) => `/scanner/shift?${new URLSearchParams({ range: days === 7 ? "week" : "today", ...(team ? { who: "team" } : {}), ...p })}`;

  return (
    <ScannerFrame ctx={ctx} here="/scanner/shift">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{team ? "Team shift" : "My shift"}</h1>
          <p className="mt-0.5 text-sm text-white/60">
            {team ? `Everyone at ${ctx.location.name}` : ctx.auth.user.name} · {days === 1 ? "last 24 hours" : "last 7 days"}
          </p>
        </div>
      </div>
      <div className="flex gap-2">
        <Seg items={[{ href: q({ range: "today" }), label: "Today", on: days === 1 }, { href: q({ range: "week" }), label: "7 days", on: days === 7 }]} />
        {ctx.isManager && (
          <Seg
            items={[
              { href: `/scanner/shift?range=${days === 7 ? "week" : "today"}`, label: "Me", on: !team },
              { href: `/scanner/shift?range=${days === 7 ? "week" : "today"}&who=team`, label: "Team", on: team },
            ]}
          />
        )}
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <Tile label="Points given" value={totals.pointsGiven.toLocaleString("en-US")} hint={`${totals.purchases} purchases · ${totals.visits} check-ins`} />
        <Tile label="Sales logged" value={formatMoney(totals.salesCents, ctx.auth.org.currency)} hint={`${totals.receipts} with receipt photo`} />
        <Tile label="Rewards redeemed" value={totals.redeems.toLocaleString("en-US")} hint={`${totals.pointsRedeemed.toLocaleString("en-US")} points`} />
        <Tile label="Gift cards sold" value={formatMoney(totals.giftSoldCents, ctx.auth.org.currency)} hint={`${totals.reviewAsks} review requests sent`} />
      </div>

      {team && people.length > 0 && (
        <section>
          <div className="mb-2 text-xs font-medium tracking-wide text-white/40 uppercase">By team member</div>
          <ul className="divide-y divide-white/5 rounded-2xl bg-white/[0.03] ring-1 ring-white/10">
            {people.map((p) => (
              <li key={p.userId ?? "none"} className="flex items-center gap-3 px-4 py-3 text-sm">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-white/10 text-xs font-semibold">{(p.name ?? "?").slice(0, 1)}</span>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{p.name ?? "Removed user"}</div>
                  <div className="text-xs text-white/40">
                    {p.actions} actions · {formatMoney(p.salesCents, ctx.auth.org.currency)} sales
                  </div>
                </div>
                <span className="font-semibold text-emerald-300 tabular-nums">+{p.pointsGiven.toLocaleString("en-US")}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <div className="mb-2 text-xs font-medium tracking-wide text-white/40 uppercase">Activity</div>
        {log.length === 0 ? (
          <div className="rounded-2xl bg-white/[0.03] p-6 text-center text-sm text-white/50 ring-1 ring-white/10">Nothing yet. Scans show up here as you go.</div>
        ) : (
          <ul className="divide-y divide-white/5 rounded-2xl bg-white/[0.03] ring-1 ring-white/10">
            {log.map((a) => (
              <li key={a.id} className="flex items-center gap-3 px-4 py-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/[0.07]">
                  <Icon name={ICONS[a.action]} className="h-4 w-4 text-white/70" />
                </span>
                <div className="min-w-0 flex-1">
                  {a.customerId ? (
                    <Link href={`/scanner/c/${a.customerId}`} className="block truncate text-sm font-medium">
                      {a.customerName ?? "Customer"}
                    </Link>
                  ) : (
                    <div className="truncate text-sm font-medium">{a.note ?? ACTION_LABELS[a.action]}</div>
                  )}
                  <div className="flex items-center gap-1.5 truncate text-xs text-white/40">
                    {ACTION_LABELS[a.action]} · {time(a.createdAt, days)}
                    {team && a.staffName && ` · ${a.staffName.split(" ")[0]}`}
                    {a.offline && <span className="rounded bg-amber-400/15 px-1 text-[10px] text-amber-200">synced</span>}
                  </div>
                </div>
                {a.hasReceipt &&
                  (ctx.isManager ? (
                    <a href={`${base}/api/receipts/${a.id}`} target="_blank" className="rounded-lg bg-white/[0.07] p-1.5" aria-label="View receipt photo">
                      <Icon name="camera" className="h-4 w-4 text-white/60" />
                    </a>
                  ) : (
                    <Icon name="camera" className="h-4 w-4 text-white/30" aria-label="Receipt photo saved" />
                  ))}
                <span className={cx("shrink-0 text-sm font-semibold tabular-nums", a.status !== "done" ? "text-white/40" : a.points < 0 || a.amountCents < 0 ? "text-rose-300" : "text-emerald-300")}>
                  {a.status !== "done"
                    ? STATUS_LABELS[a.status]
                    : a.points
                    ? `${a.points > 0 ? "+" : ""}${a.points.toLocaleString("en-US")}`
                    : a.amountCents
                      ? `${a.amountCents < 0 ? "−" : ""}${formatMoney(Math.abs(a.amountCents), ctx.auth.org.currency)}`
                      : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <LogoutButton action={scannerLogout} name={ctx.auth.user.name} />
      <Link href="/password?next=/scanner" className="-mt-2 text-center text-sm text-white/60">
        Change password
      </Link>
    </ScannerFrame>
  );
}

function time(d: Date, days: number) {
  return days === 1
    ? d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: TZ })
    : d.toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: TZ });
}
// Businesses don't have a time zone setting yet; Pacific matches the first customers (Vancouver).
const TZ = process.env.BUSINESS_TIME_ZONE || "America/Vancouver";

function Seg({ items }: { items: { href: string; label: string; on: boolean }[] }) {
  return (
    <div className="flex rounded-full bg-white/5 p-1 ring-1 ring-white/10">
      {items.map((i) => (
        <Link key={i.label} href={i.href} className={cx("rounded-full px-3.5 py-1.5 text-xs font-semibold", i.on ? "bg-white text-slate-900" : "text-white/60")}>
          {i.label}
        </Link>
      ))}
    </div>
  );
}

function Tile({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-2xl bg-white/[0.04] p-4 ring-1 ring-white/10">
      <div className="text-xs text-white/50">{label}</div>
      <div className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{value}</div>
      <div className="mt-0.5 truncate text-[11px] text-white/40">{hint}</div>
    </div>
  );
}

export default function ShiftPage(props: PageProps<"/scanner/shift">) {
  return (
    <Suspense fallback={<Loading />}>
      <Shift {...props} />
    </Suspense>
  );
}
