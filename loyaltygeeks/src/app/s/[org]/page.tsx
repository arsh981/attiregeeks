import Link from "next/link";
import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { Icon } from "@/components/icons";
import { StoreHero } from "@/components/store-hero";
import { getStoreLook } from "@/server/store-look";
import { currencySymbol } from "@/lib/loyalty";
import { findOrg, redirectToCurrent } from "@/server/store-links";

export default async function StorePicker({ params, searchParams }: PageProps<"/s/[org]">) {
  const { org: slug } = await params;
  const org = await findOrg(slug);
  if (!org) notFound();
  if (org.slug !== slug) redirectToCurrent(`/s/${org.slug}`, await searchParams);
  const locations = await db
    .select()
    .from(schema.locations)
    .where(eq(schema.locations.orgId, org.id))
    .orderBy(asc(schema.locations.name));

  return (
    <>
      <StoreHero
        look={await getStoreLook(org.id)}
        name={org.name}
        subtitle={<>Order ahead for pickup and earn {org.pointsPerDollar} points for every {currencySymbol(org.currency)}1.</>}
      />
      <div className="mx-auto -mt-6 max-w-xl px-4">
        <div className="rounded-3xl bg-white p-5 shadow-card ring-1 ring-slate-900/5 md:p-6">
          <h2 className="mb-4 font-semibold">Choose a location</h2>
          <ul className="space-y-3">
            {locations.map((l) => (
              <li key={l.id}>
                <Link
                  href={`/s/${org.slug}/${l.slug}`}
                  className="group flex items-center gap-4 rounded-2xl p-4 ring-1 ring-slate-200 transition hover:bg-brand-50/50 hover:ring-brand-300"
                >
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-600">
                    <Icon name="pin" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold">{l.name}</div>
                    {l.address && <div className="truncate text-sm text-slate-500">{l.address}</div>}
                    {!l.acceptingOrders && <div className="mt-1 text-sm text-red-600">Not taking online orders right now</div>}
                  </div>
                  <Icon name="arrowRight" className="h-5 w-5 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-brand-500" />
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <Link
          href={`/s/${org.slug}/join`}
          className="mt-4 flex items-center gap-4 rounded-3xl bg-white p-5 shadow-card ring-1 ring-slate-900/5 transition hover:ring-brand-300"
        >
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-600">
            <Icon name="gift" />
          </span>
          <div className="flex-1">
            <div className="font-semibold">Join our rewards</div>
            <div className="text-sm text-slate-500">Get a free rewards card and earn points every visit.</div>
          </div>
          <Icon name="arrowRight" className="h-5 w-5 text-slate-300" />
        </Link>
      </div>
    </>
  );
}
