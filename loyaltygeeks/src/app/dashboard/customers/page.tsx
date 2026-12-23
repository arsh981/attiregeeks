import Form from "next/form";
import Link from "next/link";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { canExportCustomers, requireAuth } from "@/lib/auth";
import { flashFrom } from "@/lib/forms";
import { formatMoney } from "@/lib/loyalty";
import { countSegment, listCustomers } from "@/server/segments";
import { Badge, Button, ButtonAnchor, ButtonLink, Card, Empty, Field, Flash, Input, PageHeader, Select, Table, Td } from "@/components/ui";
import { addCustomer } from "../actions";

export default async function CustomersPage({ searchParams }: PageProps<"/dashboard/customers">) {
  const auth = await requireAuth();
  const sp = await searchParams;
  const flash = flashFrom(sp);
  const q = typeof sp.q === "string" ? sp.q : "";
  const segId = typeof sp.segment === "string" ? sp.segment : "";
  const segments = await db.select().from(schema.segments).where(eq(schema.segments.orgId, auth.org.id));
  const seg = segId
    ? (await db.select().from(schema.segments).where(and(eq(schema.segments.id, segId), eq(schema.segments.orgId, auth.org.id))))[0]
    : undefined;
  const rules = seg?.rules ?? {};
  const [rows, total] = await Promise.all([listCustomers(auth.org.id, { rules, q, limit: 200 }), countSegment(auth.org.id, rules)]);
  const filter = new URLSearchParams({ ...(q && { q }), ...(seg && { segment: seg.id }) }).toString();
  const exportHref = `${process.env.BASE_PATH ?? ""}/api/customers/export${filter && `?${filter}`}`;

  return (
    <>
      <PageHeader
        title="Customers"
        subtitle="One contact list across ordering, in-store points and reviews, shared by every location."
        actions={
          auth.role !== "staff" && (
            <div className="flex flex-wrap gap-2">
              {canExportCustomers(auth) && rows.length > 0 && (
                <ButtonAnchor href={exportHref} download variant="secondary">
                  {filter ? "Download this list" : "Download spreadsheet"}
                </ButtonAnchor>
              )}
              <ButtonLink href="/dashboard/customers/import" variant="secondary">
                Import customers
              </ButtonLink>
            </div>
          )
        }
      />
      <Flash {...flash} />
      <div className="grid gap-6 lg:grid-cols-4">
        <div className="lg:col-span-3">
          <Card>
            <Form action="/dashboard/customers" data-search className="mb-4 flex flex-wrap gap-2">
              <Input name="q" defaultValue={q} placeholder="Search name, phone or email" className="max-w-xs" />
              <Select name="segment" defaultValue={segId} className="max-w-xs">
                <option value="">All customers</option>
                {segments.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
              <Button variant="secondary">Apply</Button>
              <span className="ml-auto self-center text-sm text-slate-500">
                {total} {seg ? `in "${seg.name}"` : "total"}
              </span>
            </Form>
            {rows.length === 0 ? (
              <Empty>No customers match. They&apos;re added automatically when someone orders or earns points.</Empty>
            ) : (
              <Table head={["Customer", "Points", "Visits", "Spent", "Last visit", ""]}>
                {rows.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <Td>
                      <Link href={`/dashboard/customers/${c.id}`} className="font-medium text-brand-700 hover:underline">
                        {c.name ?? "Unnamed"}
                      </Link>
                      <div className="text-xs text-slate-500">{c.phone ?? c.email}</div>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {c.marketingOptIn && <Badge tone="green">opted in</Badge>}
                        {c.unsubscribedAt && <Badge tone="red">unsubscribed</Badge>}
                        {c.tags.map((t) => (
                          <Badge key={t}>{t}</Badge>
                        ))}
                      </div>
                    </Td>
                    <Td>{c.pointsBalance.toLocaleString()}</Td>
                    <Td>{c.visitCount}</Td>
                    <Td>{formatMoney(c.totalSpentCents, auth.org.currency)}</Td>
                    <Td>{c.lastVisitAt ? c.lastVisitAt.toLocaleDateString() : "—"}</Td>
                    <Td>
                      <Link href={`/dashboard/customers/${c.id}`} className="text-sm text-brand-600">
                        Open
                      </Link>
                    </Td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        </div>
        <Card title="Add customer" className="h-fit">
          <form action={addCustomer} className="space-y-3">
            <Field label="Name">
              <Input name="name" />
            </Field>
            <Field label="Phone">
              <Input name="phone" type="tel" />
            </Field>
            <Field label="Email">
              <Input name="email" type="email" />
            </Field>
            <Field label="Birthday">
              <Input name="birthday" type="date" />
            </Field>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="optIn" /> Agreed to receive offers
            </label>
            <Button className="w-full">Save</Button>
          </form>
        </Card>
      </div>
    </>
  );
}
