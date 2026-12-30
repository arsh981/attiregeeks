import { requireAuth } from "@/lib/auth";
import { flashFrom } from "@/lib/forms";
import { Badge, Button, Card, Flash, Input, PageHeader } from "@/components/ui";
import { getLocations } from "@/server/queries";
import { appUrl } from "@/server/messaging";
import { cloverCallbackUrl, cloverConfig, cloverStats, getCloverConnections } from "@/server/clover";
import { disconnectCloverAction, setOrdersToClover } from "./actions";

/** POS integrations: link each location to its Clover account so sales earn points by themselves. */
export default async function IntegrationsPage({ searchParams }: PageProps<"/dashboard/integrations">) {
  const auth = await requireAuth("owner");
  const flash = flashFrom(await searchParams);
  const config = cloverConfig();
  const [locations, connections, stats] = await Promise.all([
    getLocations(auth),
    getCloverConnections(auth.org.id),
    cloverStats(auth.org.id),
  ]);
  const byLocation = new Map(connections.map((c) => [c.locationId, c]));

  return (
    <>
      <PageHeader
        title="POS integrations"
        subtitle="Connect your Clover POS and customers earn points on every sale automatically, at your normal points rate and tier bonus."
      />
      <Flash {...flash} />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title="Clover" actions={<Badge tone={connections.length ? "green" : "gray"}>{connections.length ? "Connected" : "Not connected"}</Badge>}>
            {!config ? (
              <p className="text-sm text-slate-500">Clover isn&apos;t available on this LoyaltyGeeks install yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {locations.map((l) => {
                  const c = byLocation.get(l.id);
                  return (
                    <li key={l.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                      <div>
                        <div className="font-medium text-slate-900">{l.name}</div>
                        <div className="text-xs text-slate-500">
                          {c
                            ? `Clover ${c.merchantName ?? c.merchantId}${c.lastEventAt ? ` · last sale synced ${c.lastEventAt.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}` : " · waiting for the first sale"}`
                            : "Not linked to Clover"}
                        </div>
                        {c?.lastError && <div className="mt-1 text-xs text-red-600">Last problem: {c.lastError}</div>}
                        {c && (
                          <form action={setOrdersToClover} className="mt-2 flex flex-wrap items-center gap-2">
                            <input type="hidden" name="locationId" value={l.id} />
                            <input type="hidden" name="on" value={l.ordersToClover ? "" : "on"} />
                            <Badge tone={l.ordersToClover ? "green" : "gray"}>{l.ordersToClover ? "Online orders go to Clover" : "Online orders stay in the dashboard"}</Badge>
                            <Button variant="secondary">{l.ordersToClover ? "Stop sending" : "Send online orders to Clover"}</Button>
                          </form>
                        )}
                      </div>
                      {c ? (
                        <form action={disconnectCloverAction}>
                          <input type="hidden" name="locationId" value={l.id} />
                          <Button variant="secondary">Disconnect</Button>
                        </form>
                      ) : (
                        <a
                          href={appUrl(`/api/clover/connect?location=${l.id}`)}
                          className="rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
                        >
                          Connect Clover
                        </a>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <Card title="How it works">
            <ol className="list-decimal space-y-2 pl-5 text-sm text-slate-600">
              <li>Press Connect Clover on a location and sign in with that store&apos;s Clover account. Each Clover account links to one location.</li>
              <li>At the register, add the customer to the order in Clover (search by phone or create them). Their phone or email is how we find their rewards account; new people get one automatically.</li>
              <li>When the order is paid, points land on their account and Wallet card within seconds. Points are on the amount before tax and tips.</li>
              <li>Refunds on Clover take the points back. Adding the customer after payment still works.</li>
            </ol>
          </Card>

          <Card title="Online orders on Clover">
            <ul className="list-disc space-y-2 pl-5 text-sm text-slate-600">
              <li>Switch it on for a location and each new online order also appears on that store&apos;s Clover and goes to its order printer. Orders paid by card are sent once they&apos;re paid.</li>
              <li>Orders paid online show $0 on Clover and say PAID ONLINE, so nobody is charged twice. For pay at pickup, take the payment on Clover.</li>
              <li>Points and sales are counted once, on the online order. Mark orders ready or cancel them on Orders &amp; POS; cancelling there takes an unpaid order off Clover.</li>
              <li>If you connected Clover before this was added, uninstall LoyaltyGeeks in Clover, install it again and connect again, so Clover lets us add orders.</li>
            </ul>
          </Card>
        </div>

        <div className="space-y-4">
          <Card title="Clover sales so far">
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between"><dt className="text-slate-500">Orders seen</dt><dd className="font-semibold">{stats.orders}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-500">With a customer</dt><dd className="font-semibold">{stats.withCustomer}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-500">Points given</dt><dd className="font-semibold">{stats.points.toLocaleString("en-US")}</dd></div>
            </dl>
          </Card>
          {auth.isAdmin && (
            <Card title="Platform admin: Clover app setup">
              <div className="space-y-2 text-xs text-slate-600">
                <p>
                  In the Clover developer dashboard, create one app with permissions Read customers, Read orders, Read payments,
                  Read merchant, Read inventory (for menu import) and Write orders (for sending online orders).
                  Set its Site URL to:
                </p>
                <Input readOnly value={cloverCallbackUrl()} className="font-mono text-xs" aria-label="Clover site URL" />
                <p>Webhook URL (tick Orders and Payments):</p>
                <Input readOnly value={appUrl("/api/clover/webhook")} className="font-mono text-xs" aria-label="Clover webhook URL" />
                <p>
                  Then add Worker secrets <code>CLOVER_APP_ID</code>, <code>CLOVER_APP_SECRET</code> and <code>CLOVER_WEBHOOK_AUTH_CODE</code>
                  {" "}(plus <code>CLOVER_ENV=sandbox</code> while testing). Status: {config ? `on (${config.env})` : "not set"}.
                </p>
              </div>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
