import { requireStoreAccess } from "@/lib/auth";
import { flashFrom } from "@/lib/forms";
import { currencySymbol } from "@/lib/loyalty";
import { getLocations } from "@/server/queries";
import { deliveryOffered, getCourierConnections } from "@/server/deliveries";
import { canTakeCardPayments } from "@/server/payments";
import { Badge, Button, ButtonLink, Card, Field, Flash, Input, PageHeader, Select } from "@/components/ui";
import { connectCourier, disconnectCourier, saveDelivery } from "./actions";

const SETUP = {
  uber: {
    name: "Uber Direct",
    site: "https://direct.uber.com",
    steps: "Sign up at direct.uber.com, add a card under Billing, then open Developer and copy the three keys.",
    fields: [
      ["customerId", "Customer ID"],
      ["clientId", "Client ID"],
      ["clientSecret", "Client secret"],
    ],
  },
  doordash: {
    name: "DoorDash Drive",
    site: "https://developer.doordash.com",
    steps: "Create a DoorDash developer account and an access key. Real deliveries need DoorDash's approval first, which includes a short video call.",
    fields: [
      ["developerId", "Developer ID"],
      ["keyId", "Key ID"],
      ["signingSecret", "Signing secret"],
    ],
  },
} as const;

export default async function DeliveryPage({ searchParams }: PageProps<"/dashboard/delivery">) {
  const auth = await requireStoreAccess();
  const flash = flashFrom(await searchParams);
  const locations = await getLocations(auth);
  const connections = await getCourierConnections(locations.map((l) => l.id));
  const offered = await Promise.all(locations.map((l) => deliveryOffered(l)));
  const money = currencySymbol(auth.org.currency);

  return (
    <>
      <PageHeader
        title="Delivery"
        subtitle="Customers order on your own page and a driver brings it. Each location connects its own account, and the driver company bills that account directly."
      />
      <Flash {...flash} />
      {locations.some((l) => !canTakeCardPayments(l)) && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-amber-50 p-4 text-sm text-amber-900 ring-1 ring-amber-200">
          <span>
            Delivery orders are paid online, so customers can&apos;t choose delivery until card payments are on for that location. Still off:{" "}
            {locations.filter((l) => !canTakeCardPayments(l)).map((l) => l.name).join(", ")}.
          </span>
          <ButtonLink href="/dashboard/payments" variant="secondary">
            Set up card payments
          </ButtonLink>
        </div>
      )}

      <div className="space-y-4">
        {locations.map((l, i) => {
          const d = l.delivery;
          const state = offered[i];
          return (
            <Card
              key={l.id}
              title={l.name}
              actions={
                <Badge tone={state === "yes" ? "green" : state === "test" ? "amber" : "gray"}>
                  {state === "yes" ? "Delivering" : state === "test" ? "Only your team sees it" : d?.enabled ? "Not ready yet" : "Off"}
                </Badge>
              }
            >
              <form action={saveDelivery} className="grid gap-3 sm:grid-cols-6">
                <input type="hidden" name="locationId" value={l.id} />
                <label className="flex items-center gap-2 text-sm font-medium sm:col-span-6">
                  <input type="checkbox" name="enabled" defaultChecked={d?.enabled} /> Offer delivery from this location
                </label>
                <div className="sm:col-span-2">
                  <Field label="Who delivers">
                    <Select name="courier" defaultValue={d?.courier ?? "cheapest"}>
                      <option value="cheapest">Cheapest company connected here</option>
                      <option value="uber">Uber</option>
                      <option value="doordash">DoorDash</option>
                      <option value="own">Own driver</option>
                    </Select>
                  </Field>
                </div>
                <div className="sm:col-span-2">
                  <Field label={`Customer pays (${money})`} hint="Blank = the driver company's price. If you set a lower fee, you pay the rest.">
                    <Input name="fee" inputMode="decimal" defaultValue={d?.feeCents != null ? (d.feeCents / 100).toFixed(2) : ""} placeholder="Driver's price" />
                  </Field>
                </div>
                <Field label={`Smallest order (${money})`}>
                  <Input name="minOrder" inputMode="decimal" defaultValue={d?.minOrderCents ? (d.minOrderCents / 100).toFixed(2) : ""} placeholder="0" />
                </Field>
                <Field label="Cooking time (min)">
                  <Input name="prepMinutes" inputMode="numeric" defaultValue={d?.prepMinutes ?? 20} />
                </Field>
                <div className="sm:col-span-4">
                  <Field label="Pickup street address">
                    <Input name="street" required defaultValue={d?.address.street ?? l.address ?? ""} placeholder="123 Main St" />
                  </Field>
                </div>
                <div className="sm:col-span-2">
                  <Field label="Unit">
                    <Input name="unit" defaultValue={d?.address.unit ?? ""} />
                  </Field>
                </div>
                <div className="sm:col-span-2">
                  <Field label="City">
                    <Input name="city" required defaultValue={d?.address.city ?? ""} />
                  </Field>
                </div>
                <Field label="Province or state">
                  <Input name="region" required maxLength={2} defaultValue={d?.address.region ?? ""} placeholder="BC" />
                </Field>
                <Field label="Postal code">
                  <Input name="postalCode" required defaultValue={d?.address.postalCode ?? ""} placeholder="V6B 1A1" />
                </Field>
                <div className="sm:col-span-2">
                  <Field label="Country">
                    <Select name="country" defaultValue={d?.address.country ?? "CA"}>
                      <option value="CA">Canada</option>
                      <option value="US">United States</option>
                    </Select>
                  </Field>
                </div>
                <div className="sm:col-span-6">
                  <Field label="Own driver only: postal codes you deliver to" hint="The first part is enough, separated by commas.">
                    <Input name="postcodes" defaultValue={d?.postcodes.join(", ") ?? ""} placeholder="V6K, V6J, V6H" />
                  </Field>
                </div>
                <div className="sm:col-span-6">
                  <Button>Save</Button>
                </div>
              </form>
              <h3 className="mb-3 mt-6 border-t border-slate-100 pt-5 text-sm font-semibold">Driver accounts for {l.name}</h3>
              <div className="grid gap-4 md:grid-cols-2">
        {(["uber", "doordash"] as const).map((courier) => {
          const s = SETUP[courier];
          const c = connections.find((x) => x.locationId === l.id && x.courier === courier);
          return (
            <div key={courier} className="rounded-xl p-4 ring-1 ring-slate-200">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">{s.name}</h3>
                <Badge tone={c ? (c.test ? "amber" : "green") : "gray"}>{c ? (c.test ? "Test keys" : "Connected") : "Not connected"}</Badge>
              </div>
              <p className="text-sm text-slate-600">
                {s.steps}{" "}
                <a href={s.site} target="_blank" rel="noreferrer" className="font-medium text-brand-700">
                  Open {s.name} ↗
                </a>
              </p>
              {c?.test && <p className="mt-2 text-sm text-amber-800">With test keys no real driver comes, so only your team sees the delivery option.</p>}
              <details className="mt-3">
                <summary className="cursor-pointer text-sm font-medium text-slate-700">{c ? "Change keys" : "Enter keys"}</summary>
                <form action={connectCourier} className="mt-3 space-y-3">
                  <input type="hidden" name="locationId" value={l.id} />
                  <input type="hidden" name="courier" value={courier} />
                  {s.fields.map(([name, label]) => (
                    <Field key={name} label={label}>
                      <Input name={name} required autoComplete="off" type={/secret/i.test(name) ? "password" : "text"} />
                    </Field>
                  ))}
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="test" /> These are test keys
                  </label>
                  <Button className="w-full">Connect</Button>
                </form>
              </details>
              {c && (
                <form action={disconnectCourier} className="mt-3">
                  <input type="hidden" name="locationId" value={l.id} />
                  <input type="hidden" name="courier" value={courier} />
                  <Button variant="secondary">Disconnect</Button>
                </form>
              )}
            </div>
          );
        })}
              </div>
            </Card>
          );
        })}
        <Card title="Skip or your own driver" actions={<Badge>By hand</Badge>}>
          <p className="text-sm text-slate-600">
            Skip has no public way for other ordering pages to call its drivers. If your Skip rep sets you up with SkipGo, or you have your own driver,
            choose <strong>Own driver</strong> above: you arrange the driver, and customers still order, pay and follow the order here.
          </p>
        </Card>
      </div>
    </>
  );
}
