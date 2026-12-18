import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireAuth } from "@/lib/auth";
import { flashFrom } from "@/lib/forms";
import { countSegment, describeRules } from "@/server/segments";
import { getLocations } from "@/server/queries";
import { Button, Card, Empty, Field, Flash, Input, PageHeader, Select } from "@/components/ui";
import { deleteSegment, saveSegment } from "../actions";
import { currencySymbol } from "@/lib/loyalty";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export default async function SegmentsPage({ searchParams }: PageProps<"/dashboard/segments">) {
  const auth = await requireAuth();
  const flash = flashFrom(await searchParams);
  const [segments, locations] = await Promise.all([
    db.select().from(schema.segments).where(eq(schema.segments.orgId, auth.org.id)).orderBy(asc(schema.segments.name)),
    getLocations(auth),
  ]);
  const locNames = Object.fromEntries(locations.map((l) => [l.id, l.name]));
  const counts = await Promise.all(segments.map((s) => countSegment(auth.org.id, s.rules)));

  return (
    <>
      <PageHeader title="Segments" subtitle="Saved groups of customers, like VIPs, lapsed regulars or this month's birthdays." />
      <Flash {...flash} />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          {segments.length === 0 && <Empty>No segments yet. Try “VIPs: 10+ visits” or “Lapsed: no visit in 45 days”.</Empty>}
          {segments.map((s, i) => (
            <Card key={s.id}>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <Link href={`/dashboard/customers?segment=${s.id}`} className="font-medium text-brand-700 hover:underline">
                    {s.name}
                  </Link>
                  <div className="text-sm text-slate-500">{describeRules(s.rules, locNames, auth.org.currency)}</div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-2xl font-semibold">{counts[i]}</span>
                  {auth.role !== "staff" && (
                    <form action={deleteSegment}>
                      <input type="hidden" name="id" value={s.id} />
                      <Button variant="ghost">Delete</Button>
                    </form>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
        {auth.role !== "staff" && (
          <Card title="New segment" className="h-fit">
            <form action={saveSegment} className="space-y-3">
              <Field label="Name">
                <Input name="name" required placeholder="VIPs" />
              </Field>
              <p className="text-xs text-slate-500">Fill in only the rules you need. Customers must match all of them.</p>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Min visits">
                  <Input name="minVisits" type="number" min={0} />
                </Field>
                <Field label="Max visits">
                  <Input name="maxVisits" type="number" min={0} />
                </Field>
                <Field label="No visit in (days)">
                  <Input name="inactiveDays" type="number" min={1} />
                </Field>
                <Field label="Visited within (days)">
                  <Input name="activeWithinDays" type="number" min={1} />
                </Field>
                <Field label={`Min spend (${currencySymbol(auth.org.currency)})`}>
                  <Input name="minSpent" inputMode="decimal" />
                </Field>
                <Field label="Min points">
                  <Input name="minPoints" type="number" min={0} />
                </Field>
              </div>
              <Field label="Birthday month">
                <Select name="birthdayMonth">
                  <option value="">Any</option>
                  {MONTHS.map((m, i) => (
                    <option key={m} value={i + 1}>
                      {m}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Tag">
                <Input name="tag" placeholder="vip" />
              </Field>
              <Field label="Home location">
                <Select name="locationId">
                  <option value="">Any</option>
                  {locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="marketingOptInOnly" /> Only customers who opted in to offers
              </label>
              <Button className="w-full">Save segment</Button>
            </form>
          </Card>
        )}
      </div>
    </>
  );
}
