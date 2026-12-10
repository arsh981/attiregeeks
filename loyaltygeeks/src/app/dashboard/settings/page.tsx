import { requireAuth } from "@/lib/auth";
import { flashFrom } from "@/lib/forms";
import { formatMoney } from "@/lib/loyalty";
import { Button, Card, Field, Flash, Input, PageHeader, Textarea } from "@/components/ui";
import { saveSettings } from "../actions";

export default async function SettingsPage({ searchParams }: PageProps<"/dashboard/settings">) {
  const auth = await requireAuth("owner");
  const flash = flashFrom(await searchParams);
  const o = auth.org;
  const spendForReward = o.rewardThreshold / o.pointsPerDollar;

  return (
    <>
      <PageHeader title="Settings" />
      <Flash {...flash} />
      <form action={saveSettings} className="grid gap-6 lg:grid-cols-2">
        <Card title="Business">
          <div className="space-y-3">
            <Field label="Business name">
              <Input name="name" defaultValue={o.name} />
            </Field>
            <Field label="Sales tax (%)" hint="Added to online orders.">
              <Input name="taxRate" inputMode="decimal" defaultValue={(o.taxRateBps / 100).toString()} />
            </Field>
          </div>
        </Card>
        <Card title="Loyalty program">
          <div className="space-y-3">
            <Field label="Points per $1 spent">
              <Input name="pointsPerDollar" type="number" min={1} defaultValue={o.pointsPerDollar} />
            </Field>
            <Field label="Points needed for a reward">
              <Input name="rewardThreshold" type="number" min={1} defaultValue={o.rewardThreshold} />
            </Field>
            <Field label="Reward value ($)">
              <Input name="rewardValue" inputMode="decimal" defaultValue={(o.rewardValueCents / 100).toFixed(2)} />
            </Field>
            <p className="text-sm text-slate-500">
              Right now customers spend about {formatMoney(spendForReward * 100)} to earn {formatMoney(o.rewardValueCents)} off (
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
