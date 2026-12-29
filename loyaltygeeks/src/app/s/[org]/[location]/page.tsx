import { notFound } from "next/navigation";
import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { getRewards } from "@/server/customers";
import { getMenu, groupMenu } from "@/server/queries";
import { Storefront } from "./storefront";
import { StoreHero } from "@/components/store-hero";
import { currencySymbol, rewardOptions } from "@/lib/loyalty";
import { canTakeCardPayments } from "@/server/payments";
import { getAuth } from "@/lib/auth";
import { DAYS, isOpen, nextOpening, timeLabel } from "@/lib/hours";
import { deliveryOffered } from "@/server/deliveries";
import { orgHasAccess } from "@/server/platform";

export default async function LocationMenu({ params }: PageProps<"/s/[org]/[location]">) {
  const { org: orgSlug, location: locSlug } = await params;
  const [row] = await db
    .select({ org: schema.organizations, loc: schema.locations })
    .from(schema.locations)
    .innerJoin(schema.organizations, eq(schema.organizations.id, schema.locations.orgId))
    .where(and(eq(schema.organizations.slug, orgSlug), eq(schema.locations.slug, locSlug), isNull(schema.organizations.deletedAt)));
  if (!row) notFound();
  const [{ items, categories }, menuRewards] = await Promise.all([getMenu(row.org.id, true), getRewards(row.org.id)]);
  const rewards = rewardOptions(row.org, menuRewards).filter((r) => r.valueCents != null);

  const offered = await deliveryOffered(row.loc);
  // With test courier keys no real driver comes, so only the team can try it.
  const delivers = offered === "yes" || (offered === "test" && !!(await getAuth(row.org.id)));
  const { hours } = row.loc;
  const closed = !!hours && !isOpen(hours, row.loc.timeZone);
  const opens = closed ? nextOpening(hours, row.loc.timeZone) : null;

  const groups = groupMenu(items, categories);

  return (
    <>
      <StoreHero
        name={row.org.name}
        back={{ href: `/s/${row.org.slug}`, label: "All locations" }}
        subtitle={
          <>
            {row.loc.name}
            {row.loc.address && ` · ${row.loc.address}`}
          </>
        }
      >
        <div className="mt-5 flex flex-wrap gap-2 text-sm">
          <span className="rounded-full bg-white/15 px-3 py-1 ring-1 ring-white/25">{delivers ? "Pickup or delivery" : "Pickup"}</span>
          <span className="rounded-full bg-white/15 px-3 py-1 ring-1 ring-white/25">
            Earn {row.org.pointsPerDollar} pts per {currencySymbol(row.org.currency)}1
          </span>
          {rewards.map((r) => (
            <span key={r.id ?? "standard"} className="rounded-full bg-white/15 px-3 py-1 ring-1 ring-white/25">
              {r.cost.toLocaleString("en-US")} pts = {r.label}
            </span>
          ))}
        </div>
      </StoreHero>
      <div className="mx-auto max-w-5xl px-4 md:px-6">
        {!row.loc.acceptingOrders || !(await orgHasAccess(row.org.id)) ? (
          <p className="mt-6 rounded-2xl bg-amber-50 p-4 text-amber-900 ring-1 ring-amber-200">This location isn&apos;t taking online orders right now.</p>
        ) : (
          <>
            {closed && (
              <p className="mt-6 rounded-2xl bg-amber-50 p-4 text-amber-900 ring-1 ring-amber-200">
                <span className="font-semibold">We&apos;re closed right now.</span> {opens ? `Online ordering opens ${opens}. ` : ""}You can still look through
                the menu.
              </p>
            )}
            <Storefront
              closedPanel={
                closed && (
                  <>
                    <h2 className="text-lg font-bold">Online ordering hours</h2>
                    <ul className="mt-3 space-y-1.5 text-sm">
                      {DAYS.map((day, i) => (
                        <li key={day} className="flex justify-between gap-4">
                          <span className="text-slate-600">{day}</span>
                          <span className="tabular-nums">{hours![i] ? `${timeLabel(hours![i].open)} to ${timeLabel(hours![i].close)}` : "Closed"}</span>
                        </li>
                      ))}
                    </ul>
                  </>
                )
              }
              delivery={
                delivers ? { minOrderCents: row.loc.delivery!.minOrderCents, country: row.loc.delivery!.address.country, test: offered === "test" } : null
              }
              orgSlug={row.org.slug}
              currency={row.org.currency}
              payOnline={canTakeCardPayments(row.loc)}
              payAtPickup={row.org.allowPayAtPickup || !canTakeCardPayments(row.loc)}
              locationSlug={row.loc.slug}
              groups={groups.map((g) => ({
                name: g.name,
                items: g.items.map((i) => ({
                  id: i.id,
                  name: i.name,
                  description: i.description,
                  priceCents: i.priceCents,
                  options: i.options,
                  photo: i.photo,
                })),
              }))}
              rewards={rewards}
              loyalty={{
                pointsPerDollar: row.org.pointsPerDollar,
                rewardThreshold: row.org.rewardThreshold,
                rewardValueCents: row.org.rewardValueCents,
                taxRateBps: row.org.taxRateBps,
              }}
            />
          </>
        )}
      </div>
    </>
  );
}
