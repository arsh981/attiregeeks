import { requireStoreAccess } from "@/lib/auth";
import { flashFrom } from "@/lib/forms";
import { getLocations } from "@/server/queries";
import { refreshStripeStatus, stripeEnabled } from "@/server/payments";
import { Badge, Button, Card, Flash, PageHeader } from "@/components/ui";
import { savePaymentSettings } from "../actions";
import { checkStripe, connectStripe } from "./actions";

export default async function PaymentsPage({ searchParams }: PageProps<"/dashboard/payments">) {
  const auth = await requireStoreAccess();
  const sp = await searchParams;
  const flash = flashFrom(sp);
  const ready = stripeEnabled();
  // Coming back from Stripe, or not active yet: ask Stripe again.
  const locations = await Promise.all(
    (await getLocations(auth)).map(async (l) => {
      if (!ready || !l.stripeAccountId || (l.stripeCardPaymentsActive && sp.stripe !== "return")) return l;
      return { ...l, stripeCardPaymentsActive: await refreshStripeStatus(l).catch(() => l.stripeCardPaymentsActive) };
    }),
  );

  return (
    <>
      <PageHeader
        title="Card payments"
        subtitle="Each location connects its own Stripe account, so money from its online orders goes straight to that store's bank."
      />
      <Flash {...flash} />
      {!ready && (
        <p className="mb-6 rounded-2xl bg-amber-50 p-4 text-sm text-amber-900 ring-1 ring-amber-200">
          Card payments aren&apos;t available on this LoyaltyGeeks install yet (STRIPE_SECRET_KEY not set).
        </p>
      )}
      <div className="space-y-4">
        {locations.map((l) => {
          const on = l.stripeCardPaymentsActive;
          return (
            <Card
              key={l.id}
              title={l.name}
              actions={<Badge tone={on ? "green" : l.stripeAccountId ? "amber" : "gray"}>{on ? "Taking cards" : l.stripeAccountId ? "Setup not finished" : "Off"}</Badge>}
            >
              {on ? (
                <p className="text-sm text-slate-600">Customers can pay by card here. Payouts and fees are in this store&apos;s own Stripe account.</p>
              ) : (
                <div className="space-y-3 text-sm">
                  <p className="text-slate-600">The person who owns this store should do this, with their own business and bank details.</p>
                  {ready && (
                    <div className="flex flex-wrap gap-2">
                      <form action={connectStripe}>
                        <input type="hidden" name="locationId" value={l.id} />
                        <Button>{l.stripeAccountId ? "Continue Stripe setup" : "Connect Stripe"}</Button>
                      </form>
                      {l.stripeAccountId && (
                        <form action={checkStripe}>
                          <input type="hidden" name="locationId" value={l.id} />
                          <Button variant="secondary">Check status</Button>
                        </form>
                      )}
                    </div>
                  )}
                </div>
              )}
            </Card>
          );
        })}
        {auth.role === "owner" && (
          <Card title="Pay at pickup">
            <form action={savePaymentSettings} className="space-y-3 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" name="allowPayAtPickup" defaultChecked={auth.org.allowPayAtPickup} /> Also let customers pay at pickup, at every location
              </label>
              <p className="text-slate-500">A location without card payments always takes payment at pickup.</p>
              <Button variant="secondary">Save</Button>
            </form>
          </Card>
        )}
      </div>
    </>
  );
}
