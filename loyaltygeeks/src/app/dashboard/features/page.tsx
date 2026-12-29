import Link from "next/link";
import type { ReactNode } from "react";
import { and, eq, gt, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireAuth } from "@/lib/auth";
import { flashFrom } from "@/lib/forms";
import { challengeGoal, DAY_NAMES, FEATURE_KEYS, hourLabel, type FeatureKey } from "@/lib/features";
import { cleanTiers, currencySymbol, formatMoney } from "@/lib/loyalty";
import { getFeatures, listChallenges } from "@/server/features";
import { getLocations } from "@/server/queries";
import { Icon } from "@/components/icons";
import { PendingButton } from "@/components/pending-button";
import { Badge, Button, Card, cx, Field, Flash, Input, PageHeader, Select } from "@/components/ui";
import { addChallenge, removeChallenge, saveFeature, toggleFeature } from "./actions";
import { FEATURE_INFO } from "./info";
import { PlaceInput } from "./place-input";

/** Every optional loyalty feature with an on/off switch and its settings. */
export default async function FeaturesPage({ searchParams }: PageProps<"/dashboard/features">) {
  const auth = await requireAuth("owner");
  const sp = await searchParams;
  const flash = flashFrom(sp);
  const org = auth.org;
  const [f, challenges, locations, automations, [vip]] = await Promise.all([
    getFeatures(org.id),
    listChallenges(org.id),
    getLocations(auth),
    db.select().from(schema.automations).where(eq(schema.automations.orgId, org.id)),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.vipMembers)
      .where(and(eq(schema.vipMembers.orgId, org.id), gt(schema.vipMembers.expiresAt, sql`now()`))),
  ]);
  const symbol = currencySymbol(org.currency);
  const amount = (c: number) => (c / 100).toFixed(2);
  const auto = (type: string) => automations.some((a) => a.type === type && a.enabled);
  const hours = Array.from({ length: 25 }, (_, h) => h);

  const save = (key: FeatureKey, fields: ReactNode) => (
    <form action={saveFeature} className="space-y-4">
      <input type="hidden" name="key" value={key} />
      <div className="grid gap-4 sm:grid-cols-2">{fields}</div>
      <Button variant="secondary">Save settings</Button>
    </form>
  );

  const settings: Partial<Record<FeatureKey, ReactNode>> = {
    referrals: save(
      "referrals",
      <>
        <Field label="Points for the customer who invites">
          <Input name="referrerPoints" inputMode="numeric" defaultValue={f.referrals.config.referrerPoints} />
        </Field>
        <Field label="Points for the friend">
          <Input name="friendPoints" inputMode="numeric" defaultValue={f.referrals.config.friendPoints} />
        </Field>
        <Field label={`Smallest first purchase (${symbol})`} hint="0 = any purchase counts.">
          <Input name="minSpend" inputMode="decimal" defaultValue={amount(f.referrals.config.minSpendCents)} />
        </Field>
        <Field label="Most friends paid per 30 days" hint="Stops one person inviting made-up friends. Friends over the limit still get their own points.">
          <Input name="maxPerMonth" inputMode="numeric" defaultValue={f.referrals.config.maxPerMonth} />
        </Field>
      </>,
    ),
    double_points: save(
      "double_points",
      <>
        <fieldset className="sm:col-span-2">
          <legend className="mb-1.5 text-sm font-medium text-slate-700">Days</legend>
          <div className="flex flex-wrap gap-2">
            {DAY_NAMES.map((d, i) => (
              <label key={d} className="flex cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-sm ring-1 ring-slate-300 has-checked:bg-brand-50 has-checked:text-brand-700 has-checked:ring-brand-400">
                <input type="checkbox" name="days" value={i} defaultChecked={f.double_points.config.days.includes(i)} className="accent-brand-600" />
                {d.slice(0, 3)}
              </label>
            ))}
          </div>
        </fieldset>
        <Field label="From">
          <Select name="startHour" defaultValue={f.double_points.config.startHour}>
            {hours.slice(0, 24).map((h) => (
              <option key={h} value={h}>
                {hourLabel(h)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Until">
          <Select name="endHour" defaultValue={f.double_points.config.endHour}>
            {hours.slice(1).map((h) => (
              <option key={h} value={h}>
                {h === 24 ? "Midnight" : hourLabel(h)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Points">
          <Select name="multiplier" defaultValue={f.double_points.config.multiplier}>
            {[2, 3, 4, 5].map((m) => (
              <option key={m} value={m}>
                {m}x points
              </option>
            ))}
          </Select>
        </Field>
      </>,
    ),
    challenges: (
      <div className="space-y-4">
        {challenges.length > 0 && (
          <ul className="divide-y divide-slate-100 text-sm">
            {challenges.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 py-2">
                <span>
                  <span className="font-medium">{c.name}</span>
                  <span className="block text-slate-500">
                    {challengeGoal(c, (n) => formatMoney(n, org.currency))} to get {c.bonusPoints.toLocaleString("en-US")} points
                  </span>
                </span>
                <form action={removeChallenge}>
                  <input type="hidden" name="id" value={c.id} />
                  <PendingButton className="text-xs font-medium text-red-600 hover:underline">Remove</PendingButton>
                </form>
              </li>
            ))}
          </ul>
        )}
        <form action={addChallenge} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Customers have to">
              <Select name="kind">
                <option value="visits">Buy on a number of days in a month</option>
                <option value="spend">Spend an amount in a month</option>
                <option value="streak">Buy every week, weeks in a row</option>
              </Select>
            </Field>
            <Field label={`How many days, weeks or ${symbol}`}>
              <Input name="target" inputMode="decimal" placeholder="4" />
            </Field>
            <Field label="Bonus points">
              <Input name="bonusPoints" inputMode="numeric" placeholder="200" />
            </Field>
            <Field label="Name (optional)">
              <Input name="name" placeholder="Coffee regular" />
            </Field>
          </div>
          <Button variant="secondary">Add challenge</Button>
        </form>
      </div>
    ),
    stamps: save(
      "stamps",
      <>
        <Field label="Stamps needed">
          <Input name="needed" inputMode="numeric" defaultValue={f.stamps.config.needed} />
        </Field>
        <Field label="They get">
          <Input name="reward" defaultValue={f.stamps.config.reward} placeholder="Free coffee" />
        </Field>
        <Field
          label={`Smallest purchase for a stamp (${symbol})`}
          hint="0 = every purchase. One stamp per purchase, counted from the day you first turn this on."
        >
          <Input name="minSpend" inputMode="decimal" defaultValue={amount(f.stamps.config.minSpendCents)} />
        </Field>
      </>,
    ),
    vip: save(
      "vip",
      <>
        <Field label="Name">
          <Input name="name" defaultValue={f.vip.config.name} />
        </Field>
        <Field label={`Price (${symbol})`} hint="You take this at your till. Cards aren't charged automatically.">
          <Input name="price" inputMode="decimal" defaultValue={amount(f.vip.config.priceCents)} />
        </Field>
        <Field label="Lasts (days)">
          <Input name="days" inputMode="numeric" defaultValue={f.vip.config.days} />
        </Field>
        <Field label="Extra points %">
          <Input name="bonusPct" inputMode="numeric" defaultValue={f.vip.config.bonusPct} />
        </Field>
        <Field label="Other perk (optional)" hint="Shown on their card and to staff.">
          <Input name="perk" defaultValue={f.vip.config.perk} placeholder="Free coffee every Friday" />
        </Field>
      </>,
    ),
    birthday: save(
      "birthday",
      <Field
        label="Discount %"
        hint="Works on the birthday itself, once a year, for customers whose birthday is on file. Staff take it off at your till. Online orders don't get it."
      >
        <Input name="percent" inputMode="numeric" defaultValue={f.birthday.config.percent} />
      </Field>,
    ),
    nearby: save(
      "nearby",
      <>
        <div className="space-y-4 sm:col-span-2">
          {locations.map((l) => {
            const p = f.nearby.config.places[l.id];
            return <PlaceInput key={`${l.id}-${p?.lat}-${p?.lng}`} name={`place:${l.id}`} label={l.name} initial={p ? `${p.lat}, ${p.lng}` : ""} />;
          })}
          <p className="text-xs text-slate-500">In Google Maps on a computer, right-click your store and press the numbers at the top to copy them. Both wallets use up to 10 stores.</p>
        </div>
        <Field label="Message on iPhones" hint="Android writes its own message.">
          <Input name="message" defaultValue={f.nearby.config.message} />
        </Field>
      </>,
    ),
  };

  const status: Partial<Record<FeatureKey, ReactNode>> = {
    offers: f.offers.enabled && (
      <Link href="/dashboard/offers" className="font-medium text-brand-600 hover:underline">
        Send an offer
      </Link>
    ),
    ai_offers: f.ai_offers.enabled && (
      <Link href="/dashboard/offers" className="font-medium text-brand-600 hover:underline">
        Get ideas
      </Link>
    ),
    monthly_report: (
      <Link href="/dashboard/rewards-fund" className="font-medium text-brand-600 hover:underline">
        See the report
      </Link>
    ),
    vip: vip!.n > 0 && `${vip!.n} member${vip!.n === 1 ? "" : "s"} now`,
  };

  const existing: [string, string, boolean][] = [
    ["VIP tiers", "/dashboard/program", cleanTiers(org.tiers).length > 0],
    ["Welcome bonus", "/dashboard/program", org.joinBonusPoints > 0],
    ["Birthday points", "/dashboard/automations", auto("birthday")],
    ["Win back lost customers", "/dashboard/automations", auto("win_back")],
    ["Ask for reviews", "/dashboard/automations", auto("review_request")],
  ];

  return (
    <>
      <PageHeader title="Features" subtitle="Turn on only what you want. Everything here starts off, and you can switch it off again any time." />
      <Flash {...flash} />
      <div className="space-y-4">
        {FEATURE_KEYS.map((key) => {
          const info = FEATURE_INFO[key];
          const on = f[key].enabled;
          return (
            <section key={key} id={key} className="rounded-2xl bg-white p-5 shadow-card ring-1 ring-slate-900/5">
              <div className="flex items-start gap-4">
                <span className={cx("grid h-10 w-10 shrink-0 place-items-center rounded-xl", on ? "bg-brand-50 text-brand-600" : "bg-slate-100 text-slate-400")}>
                  <Icon name={info.icon} />
                </span>
                <div className="min-w-0 flex-1">
                  <h2 className="font-semibold text-slate-900">{info.title}</h2>
                  <p className="mt-0.5 max-w-2xl text-sm text-slate-500">{info.blurb}</p>
                  {status[key] && <p className="mt-1.5 text-sm text-slate-600">{status[key]}</p>}
                </div>
                <form action={toggleFeature} className="shrink-0">
                  <input type="hidden" name="key" value={key} />
                  <input type="hidden" name="on" value={on ? "0" : "1"} />
                  <PendingButton
                    role="switch"
                    aria-checked={on}
                    aria-label={info.title}
                    className={cx("relative h-7 w-12 rounded-full transition focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2 focus-visible:outline-none", on ? "bg-brand-600" : "bg-slate-300")}
                  >
                    <span className={cx("absolute top-1 left-1 h-5 w-5 rounded-full bg-white shadow transition", on && "translate-x-5")} />
                  </PendingButton>
                </form>
              </div>
              {settings[key] && (
                <details open={sp.open === key} className="mt-4 border-t border-slate-100 pt-4 sm:ml-14">
                  <summary className="cursor-pointer text-sm font-medium text-brand-700">Settings</summary>
                  <div className="mt-4 max-w-2xl">{settings[key]}</div>
                </details>
              )}
            </section>
          );
        })}

        <section className="flex items-start gap-4 rounded-2xl bg-slate-100/70 p-5 ring-1 ring-slate-900/5">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white text-slate-400">
            <Icon name="tap" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold text-slate-700">Tap to earn</h2>
            <p className="mt-0.5 max-w-2xl text-sm text-slate-500">
              Customers tap their phone on your card machine to collect points. This needs Apple&apos;s approval and card machines that support it.
            </p>
          </div>
          <Badge>Not available yet</Badge>
        </section>

        <Card title="Already in your dashboard">
          <ul className="divide-y divide-slate-100 text-sm">
            {existing.map(([label, href, on]) => (
              <li key={label} className="flex items-center justify-between py-2.5">
                <Link href={href} className="font-medium text-slate-700 hover:text-brand-700 hover:underline">
                  {label}
                </Link>
                <Badge tone={on ? "green" : "gray"}>{on ? "On" : "Off"}</Badge>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
