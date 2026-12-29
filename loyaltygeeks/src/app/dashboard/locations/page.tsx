import Link from "next/link";
import QRCode from "qrcode";
import { requireAuth } from "@/lib/auth";
import { flashFrom } from "@/lib/forms";
import { getLocations } from "@/server/queries";
import { appUrl } from "@/server/messaging";
import { activityByLocation } from "@/server/staff";
import { DAYS, isOpen, TIME_ZONES } from "@/lib/hours";
import { formatMoney } from "@/lib/loyalty";
import { Badge, Button, Card, Field, Flash, Input, PageHeader, Select } from "@/components/ui";
import { saveHours, saveLocation } from "../actions";
import { QrDownload } from "./qr-download";

export default async function LocationsPage({ searchParams }: PageProps<"/dashboard/locations">) {
  const auth = await requireAuth();
  const flash = flashFrom(await searchParams);
  const [locations, stats] = await Promise.all([getLocations(auth), activityByLocation({ orgId: auth.org.id, days: 30 })]);
  const statFor = (id: string) => stats.find((s) => s.locationId === id);
  const joinUrl = (slug: string) => appUrl(`/s/${auth.org.slug}/join?store=${encodeURIComponent(slug)}`);
  const joinQr = new Map(
    await Promise.all(locations.map(async (l) => [l.id, await QRCode.toString(joinUrl(l.slug), { type: "svg", margin: 0, color: { dark: "#1e1b4b", light: "#ffffff" } })] as const)),
  );
  const isOwner = auth.role === "owner";

  return (
    <>
      <PageHeader
        title="Locations"
        subtitle="Every location shares your menu, customers and points. Give franchise owners their own login on the Team page."
      />
      <Flash {...flash} />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          {locations.map((l) => (
            <Card
              key={l.id}
              title={
                <span className="flex items-center gap-2">
                  {l.name}
                  {l.isFranchise && <Badge tone="brand">Franchise</Badge>}
                  <Badge tone={l.acceptingOrders ? "green" : "red"}>{l.acceptingOrders ? "Taking orders" : "Paused"}</Badge>
                  {l.acceptingOrders && !isOpen(l.hours, l.timeZone) && <Badge tone="amber">Closed now</Badge>}
                </span>
              }
              actions={
                <Link href={`/s/${auth.org.slug}/${l.slug}`} target="_blank" className="text-sm text-brand-600">
                  Ordering page ↗
                </Link>
              }
            >
              <div className="mb-4 grid grid-cols-4 gap-2 rounded-xl bg-slate-50 p-3 text-center ring-1 ring-slate-200/70">
                {[
                  ["Sales logged", formatMoney(statFor(l.id)?.salesCents ?? 0, auth.org.currency)],
                  ["Visits", (statFor(l.id)?.purchases ?? 0) + (statFor(l.id)?.visits ?? 0)],
                  ["Points given", (statFor(l.id)?.pointsGiven ?? 0).toLocaleString()],
                  ["Gift cards sold", formatMoney(statFor(l.id)?.giftSoldCents ?? 0, auth.org.currency)],
                ].map(([k, v]) => (
                  <div key={k as string}>
                    <div className="text-base font-semibold text-slate-900">{v}</div>
                    <div className="text-[11px] text-slate-500">{k} · 30d</div>
                  </div>
                ))}
              </div>
              <form action={saveLocation} className="grid gap-3 sm:grid-cols-2">
                <input type="hidden" name="id" value={l.id} />
                <Field label="Name">
                  <Input name="name" defaultValue={l.name} disabled={!isOwner} />
                </Field>
                <Field label="Phone">
                  <Input name="phone" defaultValue={l.phone ?? ""} disabled={!isOwner} />
                </Field>
                <Field label="Address">
                  <Input name="address" defaultValue={l.address ?? ""} disabled={!isOwner} />
                </Field>
                <Field label="Location name in your links" hint="Follows the name unless you type your own. Old links and printed QR codes keep working.">
                  <Input name="link" defaultValue={l.slug} maxLength={48} disabled={!isOwner} />
                </Field>
                <Field label="Google review link" hint="Leave blank to use the business-wide link.">
                  <Input name="googleReviewUrl" defaultValue={l.googleReviewUrl ?? ""} disabled={!isOwner} />
                </Field>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="acceptingOrders" defaultChecked={l.acceptingOrders} disabled={!isOwner} /> Taking online orders
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="isFranchise" defaultChecked={l.isFranchise} disabled={!isOwner} /> Franchise location
                </label>
                {isOwner && (
                  <div className="sm:col-span-2">
                    <Button variant="secondary">Save</Button>
                  </div>
                )}
              </form>
              <div className="mt-4 border-t border-slate-100 pt-4">
                <Field label="Ordering link for this store">
                  <Input readOnly value={appUrl(`/s/${auth.org.slug}/${l.slug}`)} className="font-mono text-xs" />
                </Field>
              </div>
              <div className="mt-4 flex flex-col items-start gap-4 border-t border-slate-100 pt-4 sm:flex-row">
                <div className="w-28 shrink-0 rounded-xl bg-white p-2 ring-1 ring-slate-200" dangerouslySetInnerHTML={{ __html: joinQr.get(l.id)! }} />
                <div className="w-full min-w-0 space-y-2">
                  <h3 className="text-sm font-medium text-slate-900">Sign-up link for this store</h3>
                  <p className="text-xs text-slate-500">
                    New members who use it are counted for {l.name} in the monthly report. Their card and points work at every location.
                  </p>
                  <Input readOnly value={joinUrl(l.slug)} className="font-mono text-xs" aria-label={`Sign-up link for ${l.name}`} />
                  <QrDownload url={joinUrl(l.slug)} fileName={`sign-up-${l.slug}.png`} />
                </div>
              </div>
              {isOwner && (
                <details className="mt-4 border-t border-slate-100 pt-4">
                  <summary className="cursor-pointer text-sm font-medium text-slate-700">
                    Opening hours for online orders{!l.hours && <span className="font-normal text-slate-500"> (not set, so always open)</span>}
                  </summary>
                  <form action={saveHours} className="mt-3 space-y-2">
                    <input type="hidden" name="id" value={l.id} />
                    {DAYS.map((day, i) => (
                      <div key={day} className="grid grid-cols-[6rem_1fr_1fr] items-center gap-2 text-sm">
                        <span>{day}</span>
                        <Input type="time" name={`open${i}`} aria-label={`${day} opens`} defaultValue={l.hours?.[i]?.open ?? ""} />
                        <Input type="time" name={`close${i}`} aria-label={`${day} closes`} defaultValue={l.hours?.[i]?.close ?? ""} />
                      </div>
                    ))}
                    <Field label="Time zone" hint="Leave a day blank when you're closed. Leave every day blank to always take orders.">
                      <Select name="timeZone" defaultValue={l.timeZone}>
                        {TIME_ZONES.map(([z, label]) => (
                          <option key={z} value={z}>
                            {label}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Button variant="secondary">Save hours</Button>
                  </form>
                </details>
              )}
            </Card>
          ))}
        </div>
        {isOwner && (
          <Card title="Add location" className="h-fit">
            <form action={saveLocation} className="space-y-3">
              <Field label="Name">
                <Input name="name" required placeholder="Kitsilano" />
              </Field>
              <Field label="Address">
                <Input name="address" />
              </Field>
              <Field label="Phone">
                <Input name="phone" />
              </Field>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="isFranchise" /> Franchise location
              </label>
              <Button className="w-full">Add location</Button>
            </form>
          </Card>
        )}
      </div>
    </>
  );
}
