import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireAuth } from "@/lib/auth";
import { AUDIENCES, type AudienceKey } from "@/lib/features";
import { flashFrom } from "@/lib/forms";
import { getFeatures, shortDate } from "@/server/features";
import { deliveryConfigured } from "@/server/messaging";
import { audienceCounts, listOffers } from "@/server/offers";
import { Badge, Button, ButtonLink, Card, Empty, Field, Flash, Input, PageHeader, Select, Table, Td, Textarea } from "@/components/ui";
import { keepSending, sendOffer, stopOffer } from "./actions";
import { Ideas } from "./ideas";

/** Send a deal to a group of customers and see who used it. */
export default async function OffersPage({ searchParams }: PageProps<"/dashboard/offers">) {
  const auth = await requireAuth("manager");
  const sp = await searchParams;
  const flash = flashFrom(sp);
  const f = await getFeatures(auth.org.id);
  const header = <PageHeader title="Offers" subtitle="Send a deal to a group of customers. Each person can use it once." />;
  if (!f.offers.enabled) {
    return (
      <>
        {header}
        <Flash {...flash} />
        <Empty>
          <p>Offers are off.</p>
          {auth.role === "owner" ? (
            <ButtonLink href="/dashboard/features?open=offers" className="mt-3">
              Turn on in Features
            </ButtonLink>
          ) : (
            <p>Ask the owner to turn them on in Features.</p>
          )}
        </Empty>
      </>
    );
  }
  const segments = await db.select().from(schema.segments).where(eq(schema.segments.orgId, auth.org.id)).orderBy(asc(schema.segments.name));
  const [counts, offers] = await Promise.all([audienceCounts(auth.org.id, segments), listOffers(auth.org.id)]);
  const can = deliveryConfigured();
  const pre = (k: string) => (typeof sp[k] === "string" ? sp[k] : undefined);
  const people = (k: string) => `${counts[k]!.toLocaleString("en-US")} ${counts[k] === 1 ? "person" : "people"}`;

  return (
    <>
      {header}
      <Flash {...flash} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="New offer">
          <form key={`${pre("title")}-${pre("at")}`} action={sendOffer} className="space-y-4">
            <Field label="The deal">
              <Input name="title" required maxLength={60} defaultValue={pre("title")} placeholder="$5 off this week" />
            </Field>
            <Field label="Message (optional)">
              <Textarea name="body" rows={3} maxLength={300} defaultValue={pre("body")} placeholder="We'd love to see you again." />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Who gets it">
                <Select name="audience" defaultValue={pre("audience") ?? "everyone"}>
                  {(Object.keys(AUDIENCES) as AudienceKey[]).map((k) => (
                    <option key={k} value={k}>
                      {AUDIENCES[k].label} ({people(k)})
                    </option>
                  ))}
                  {segments.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({people(s.id)})
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Ends after (days)">
                <Input name="days" type="number" min={1} max={365} defaultValue={pre("days") ?? 7} />
              </Field>
            </div>
            <fieldset className="space-y-2 text-sm">
              <legend className="mb-1.5 font-medium text-slate-700">How they hear about it</legend>
              <label className="flex items-center gap-2 text-slate-600">
                <input type="checkbox" checked disabled readOnly /> On their rewards card
              </label>
              <label className="flex items-center gap-2 text-slate-600">
                <input type="checkbox" name="viaSms" disabled={!can.sms} className="accent-brand-600" /> Text {!can.sms && "(not set up yet)"}
              </label>
              <label className="flex items-center gap-2 text-slate-600">
                <input type="checkbox" name="viaEmail" disabled={!can.email} className="accent-brand-600" /> Email {!can.email && "(not set up yet)"}
              </label>
              <p className="text-xs text-slate-500">
                Texts, emails and phone alerts only go to customers who agreed to offers. People who unsubscribed get nothing.
              </p>
            </fieldset>
            <Button className="w-full">Send offer</Button>
          </form>
        </Card>
        {f.ai_offers.enabled && <Ideas />}
      </div>

      <Card title="Sent offers" className="mt-6">
        {offers.length === 0 ? (
          <Empty>No offers yet.</Empty>
        ) : (
          <Table head={["Offer", "Sent to", "Used", "Ends", ""]}>
            {offers.map(({ offer: o, live, people: n, used, waiting }) => (
              <tr key={o.id}>
                <Td>
                  <div className="font-medium">{o.title}</div>
                  <div className="text-xs text-slate-500">{["Card", o.viaSms && "text", o.viaEmail && "email"].filter(Boolean).join(", ")}</div>
                </Td>
                <Td>
                  {o.audience}
                  <div className="text-xs text-slate-500">
                    {n.toLocaleString("en-US")} {n === 1 ? "person" : "people"}
                  </div>
                </Td>
                <Td>
                  {used} <span className="text-slate-400">({n ? Math.round((used / n) * 100) : 0}%)</span>
                </Td>
                <Td className="whitespace-nowrap">{live ? shortDate(o.expiresAt) : <Badge>Ended</Badge>}</Td>
                <Td>
                  {live && (
                    <div className="flex flex-wrap justify-end gap-2">
                      {waiting > 0 && (
                        <form action={keepSending}>
                          <input type="hidden" name="id" value={o.id} />
                          <Button variant="secondary">Keep sending ({waiting} left)</Button>
                        </form>
                      )}
                      <form action={stopOffer}>
                        <input type="hidden" name="id" value={o.id} />
                        <Button variant="ghost">End now</Button>
                      </form>
                    </div>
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
