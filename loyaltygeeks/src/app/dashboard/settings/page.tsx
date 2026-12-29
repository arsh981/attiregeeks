import Link from "next/link";
import { requireAuth } from "@/lib/auth";
import { flashFrom } from "@/lib/forms";
import { CURRENCIES, currencySymbol, formatMoney } from "@/lib/loyalty";
import { Button, ButtonLink, Card, Field, Flash, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { saveSettings } from "../actions";
import { appUrl, deliveryConfigured } from "@/server/messaging";
import { walletStatus } from "@/server/wallet";
import { Badge } from "@/components/ui";

export default async function SettingsPage({ searchParams }: PageProps<"/dashboard/settings">) {
  const auth = await requireAuth("owner");
  const flash = flashFrom(await searchParams);
  const o = auth.org;
  const delivery = deliveryConfigured();
  const wallet = walletStatus();
  const spendForReward = o.rewardThreshold / o.pointsPerDollar;

  return (
    <>
      <PageHeader title="Settings" />
      <Flash {...flash} />
      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <Card title="Card payments">
          <p className="mb-3 text-sm text-slate-600">Each location now connects its own Stripe account.</p>
          <ButtonLink href="/dashboard/payments" variant="secondary">
            Open card payments
          </ButtonLink>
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
            <Field
              label="Business name in your links"
              hint={`Customers see ${appUrl(`/s/${o.slug}`)}. It follows your business name unless you type your own. Old links and printed QR codes keep working.`}
            >
              <Input name="link" defaultValue={o.slug} maxLength={48} />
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
            <p className="text-sm text-slate-500">
              Right now customers spend about {formatMoney(spendForReward * 100, o.currency)} to earn {formatMoney(o.rewardValueCents, o.currency)} off (
              {((o.rewardValueCents / (spendForReward * 100)) * 100).toFixed(1)}% back).{" "}
              <Link href="/dashboard/program" className="font-medium text-brand-600 hover:underline">
                Change reward levels
              </Link>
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
