import Link from "next/link";
import { requireAuth } from "@/lib/auth";
import { flashFrom } from "@/lib/forms";
import { getLocations } from "@/server/queries";
import { Badge, Button, Card, Field, Flash, Input, PageHeader } from "@/components/ui";
import { saveLocation } from "../actions";

export default async function LocationsPage({ searchParams }: PageProps<"/dashboard/locations">) {
  const auth = await requireAuth();
  const flash = flashFrom(await searchParams);
  const locations = await getLocations(auth);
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
                  {l.isFranchise && <Badge tone="indigo">Franchise</Badge>}
                  <Badge tone={l.acceptingOrders ? "green" : "red"}>{l.acceptingOrders ? "Taking orders" : "Paused"}</Badge>
                </span>
              }
              actions={
                <Link href={`/s/${auth.org.slug}/${l.slug}`} target="_blank" className="text-sm text-indigo-600">
                  Ordering page ↗
                </Link>
              }
            >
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
