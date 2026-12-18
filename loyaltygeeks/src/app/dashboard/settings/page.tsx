import Link from "next/link";
import { requireAuth } from "@/lib/auth";
import { flashFrom } from "@/lib/forms";
import { CURRENCIES, currencySymbol, formatMoney } from "@/lib/loyalty";
import { Button, Card, Field, Flash, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { checkStripe, connectStripe, saveSettings, savePaymentSettings } from "../actions";
import { refreshStripeStatus, stripeEnabled } from "@/server/payments";
import { deliveryConfigured } from "@/server/messaging";
import { walletStatus } from "@/server/wallet";
import { Badge } from "@/components/ui";

export default async function SettingsPage({ searchParams }: PageProps<"/dashboard/settings">) {
  const auth = await requireAuth("owner");
  const sp = await searchParams;
  const flash = flashFrom(sp);
  let o = auth.org;
  // Coming back from Stripe onboarding (or not active yet): re-check the account.
  if (o.stripeAccountId && (!o.stripeCardPaymentsActive || sp.stripe === "return")) {
    const active = await refreshStripeStatus(o).catch(() => o.stripeCardPaymentsActive);
    o = { ...o, stripeCardPaymentsActive: active };
  }
  const delivery = deliveryConfigured();
  const wallet = walletStatus();
  const spendForReward = o.rewardThreshold / o.pointsPerDollar;

  return (
    <>
      <PageHeader title="Settings" />
      <Flash {...flash} />
      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <Card
          title="Online payments"
          actions={<Badge tone={o.stripeCardPaymentsActive ? "green" : "gray"}>{o.stripeCardPaymentsActive ? "Taking cards" : "Off"}</Badge>}
        >
          {!stripeEnabled() ? (
            <p className="text-sm text-slate-500">Card payments aren&apos;t available on this LoyaltyGeeks install yet (STRIPE_SECRET_KEY not set).</p>
          ) : (
            <div className="space-y-3 text-sm">
              <p className="text-slate-600">
                Connect your own Stripe account to take card payments on your ordering page. Money goes straight to your bank; Stripe
                fees apply.
              </p>
              {o.stripeCardPaymentsActive ? (
                <form action={savePaymentSettings} className="space-y-2">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" name="allowPayAtPickup" defaultChecked={o.allowPayAtPickup} /> Also let customers pay at pickup
                  </label>
                  <Button variant="secondary">Save</Button>
                </form>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <form action={connectStripe}>
                    <Button>{o.stripeAccountId ? "Continue Stripe setup" : "Connect Stripe"}</Button>
                  </form>
                  {o.stripeAccountId && (
                    <form action={checkStripe}>
                      <Button variant="secondary">Check status</Button>
                    </form>
                  )}
                </div>
              )}
            </div>
          )}
        </Card>
        <Card title="Email & text delivery">
          <ul className="space-y-2 text-sm">
            <li className="flex items-center justify-between">
              Email <Badge tone={delivery.email ? "green" : "amber"}>{delivery.email ? "Sending" : "Not set up"}</Badge>
            </li>
            <li className="flex items-center justify-between">
              Text messages <Badge tone={delivery.sms ? "green" : "amber"}>{delivery.sms ? "Sending" : "Not set up"}</Badge>
            </li>
          </ul>
          <p className="mt-3 text-xs text-slate-500">
            Every email has an unsubscribe link and every text says “Reply STOP to opt out”. People who unsubscribe are never messaged again.
          </p>
        </Card>
        <Card title="Wallet cards">
          <ul className="space-y-2 text-sm">
            <li className="flex items-center justify-between">
              Apple Wallet <Badge tone={wallet.apple ? "green" : "amber"}>{wallet.apple ? "On" : "Not set up"}</Badge>
            </li>
            <li className="flex items-center justify-between">
              Google Wallet <Badge tone={wallet.google ? "green" : "amber"}>{wallet.google ? "On" : "Not set up"}</Badge>
            </li>
          </ul>
          <p className="mt-3 text-xs text-slate-500">
            Customers get a rewards card from your Join rewards page or after an order, and can add it to their phone&apos;s wallet. The points on it update by themselves.
          </p>
          <Link href="/dashboard/wallet" className="mt-2 inline-block text-sm font-medium text-brand-600 hover:underline">
            Share your Join rewards QR code
          </Link>
        </Card>
      </div>
      <form action={saveSettings} className="grid gap-6 lg:grid-cols-2">
        <Card title="Business">
          <div className="space-y-3">
            <Field label="Business name">
              <Input name="name" defaultValue={o.name} />
            </Field>
            <Field label="Currency" hint="Used for prices, sales, gift cards and rewards across your dashboard, scanner, ordering page and wallet cards. Clover keeps its own currency.">
              <Select name="currency" defaultValue={o.currency.toLowerCase()}>
                {Object.entries(CURRENCIES).map(([code, c]) => (
                  <option key={code} value={code}>
                    {c.symbol} {c.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Sales tax (%)" hint="Added to online orders.">
              <Input name="taxRate" inputMode="decimal" defaultValue={(o.taxRateBps / 100).toString()} />
            </Field>
          </div>
        </Card>
        <Card title="Loyalty program">
          <div className="space-y-3">
            <Field label={`Points per ${currencySymbol(o.currency)}1 spent`}>
              <Input name="pointsPerDollar" type="number" min={1} defaultValue={o.pointsPerDollar} />
            </Field>
            <Field label="Points needed for a reward">
              <Input name="rewardThreshold" type="number" min={1} defaultValue={o.rewardThreshold} />
            </Field>
            <Field label={`Reward value (${currencySymbol(o.currency)})`}>
              <Input name="rewardValue" inputMode="decimal" defaultValue={(o.rewardValueCents / 100).toFixed(2)} />
            </Field>
            <p className="text-sm text-slate-500">
              Right now customers spend about {formatMoney(spendForReward * 100, o.currency)} to earn {formatMoney(o.rewardValueCents, o.currency)} off (
              {((o.rewardValueCents / (spendForReward * 100)) * 100).toFixed(1)}% back).
            </p>
          </div>
        </Card>
        <Card title="Reviews" className="lg:col-span-2">
          <div className="space-y-3">
            <Field label="Google review link" hint="Where review requests send happy and unhappy customers alike. Locations can override it.">
              <Input name="googleReviewUrl" defaultValue={o.googleReviewUrl ?? ""} placeholder="https://g.page/r/…/review" />
            </Field>
            <Field label="Brand voice for AI replies" hint="Describe how you talk to customers.">
              <Textarea name="brandVoice" rows={3} defaultValue={o.brandVoice} />
            </Field>
          </div>
        </Card>
        <div>
          <Button>Save settings</Button>
        </div>
      </form>
    </>
  );
}
