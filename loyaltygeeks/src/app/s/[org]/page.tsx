import Link from "next/link";
import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";

export default async function StorePicker({ params }: PageProps<"/s/[org]">) {
  const { org: slug } = await params;
  const [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.slug, slug));
  if (!org) notFound();
  const locations = await db
    .select()
    .from(schema.locations)
    .where(eq(schema.locations.orgId, org.id))
    .orderBy(asc(schema.locations.name));

  return (
    <div className="mx-auto max-w-xl p-6">
      <h1 className="text-3xl font-bold">{org.name}</h1>
      <p className="mt-1 text-slate-500">Order ahead for pickup and earn {org.pointsPerDollar} points for every $1.</p>
      <h2 className="mt-8 mb-3 font-semibold">Choose a location</h2>
      <ul className="space-y-3">
        {locations.map((l) => (
          <li key={l.id}>
            <Link
              href={`/s/${org.slug}/${l.slug}`}
              className="block rounded-xl border border-slate-200 bg-white p-4 shadow-sm hover:border-indigo-400"
            >
              <div className="font-medium">{l.name}</div>
              {l.address && <div className="text-sm text-slate-500">{l.address}</div>}
              {!l.acceptingOrders && <div className="mt-1 text-sm text-red-600">Not taking online orders right now</div>}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
