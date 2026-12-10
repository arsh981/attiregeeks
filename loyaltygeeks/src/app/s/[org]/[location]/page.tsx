import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getMenu } from "@/server/queries";
import { Storefront } from "./storefront";
import { canTakeCardPayments } from "@/server/payments";

export default async function LocationMenu({ params }: PageProps<"/s/[org]/[location]">) {
  const { org: orgSlug, location: locSlug } = await params;
  const [row] = await db
    .select({ org: schema.organizations, loc: schema.locations })
    .from(schema.locations)
    .innerJoin(schema.organizations, eq(schema.organizations.id, schema.locations.orgId))
    .where(and(eq(schema.organizations.slug, orgSlug), eq(schema.locations.slug, locSlug)));
  if (!row) notFound();
  const { items, categories } = await getMenu(row.org.id, true);

  const groups = [
    ...categories.map((c) => ({ name: c.name, items: items.filter((i) => i.categoryId === c.id) })),
    { name: categories.length ? "More" : "Menu", items: items.filter((i) => !i.categoryId) },
  ].filter((g) => g.items.length);

  return (
    <div className="mx-auto max-w-5xl p-4 md:p-6">
      <Link href={`/s/${row.org.slug}`} className="text-sm text-indigo-600">
        ← All locations
      </Link>
      <h1 className="mt-2 text-3xl font-bold">{row.org.name}</h1>
      <p className="text-slate-500">
        {row.loc.name}
        {row.loc.address && ` · ${row.loc.address}`} · Order ahead for pickup
      </p>
      {!row.loc.acceptingOrders ? (
        <p className="mt-6 rounded-lg bg-amber-50 p-4 text-amber-900">This location isn&apos;t taking online orders right now.</p>
      ) : (
        <Storefront
          orgSlug={row.org.slug}
          payOnline={canTakeCardPayments(row.org)}
          payAtPickup={row.org.allowPayAtPickup || !canTakeCardPayments(row.org)}
          locationSlug={row.loc.slug}
          groups={groups.map((g) => ({
            name: g.name,
            items: g.items.map((i) => ({ id: i.id, name: i.name, description: i.description, priceCents: i.priceCents })),
          }))}
          loyalty={{
            pointsPerDollar: row.org.pointsPerDollar,
            rewardThreshold: row.org.rewardThreshold,
            rewardValueCents: row.org.rewardValueCents,
            taxRateBps: row.org.taxRateBps,
          }}
        />
      )}
    </div>
  );
}
