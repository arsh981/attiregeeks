import { requireAuth } from "@/lib/auth";
import { flashFrom } from "@/lib/forms";
import { cleanTiers, currencySymbol, formatMoney, SUGGESTED_TIERS } from "@/lib/loyalty";
import { getRewards } from "@/server/customers";
import { Button, Card, Field, Flash, Input, PageHeader } from "@/components/ui";
import { addReward, removeReward, saveProgram } from "../actions";
import { saveCounterSettings } from "../counter-actions";

/** Loyalty program: VIP tiers, rewards menu and join bonus. */
export default async function ProgramPage({ searchParams }: PageProps<"/dashboard/program">) {
  const auth = await requireAuth("owner");
  const flash = flashFrom(await searchParams);
  const org = auth.org;
  const saved = cleanTiers(org.tiers);
  const tiersOn = saved.length > 0;
  // Show the saved tiers, or suggestions to start from, plus a blank row up to 4.
  const rows = [...(tiersOn ? saved : SUGGESTED_TIERS)];
  while (rows.length < 4) rows.push({ name: "", minPoints: 0, bonusPct: 0 });
  const rewards = await getRewards(org.id);

  return (
    <>
      <PageHeader
        title="Loyalty program"
        subtitle={`Customers earn ${org.pointsPerDollar} points per ${currencySymbol(org.currency)}1. Every ${org.rewardThreshold.toLocaleString()} points is worth ${formatMoney(org.rewardValueCents, auth.org.currency)} off (change that in Settings).`}
      />
      <Flash {...flash} />
      <div className="grid gap-6 lg:grid-cols-2">
        <form action={saveProgram} className="space-y-6">
          <Card title="VIP tiers">
            <p className="text-sm text-slate-600">
              Customers move up as they earn points (lifetime, so spending points never drops them a tier). Higher tiers earn bonus
              points on every purchase, and the tier shows on their wallet card.{" "}
              {!tiersOn && <strong>Tiers are off. Save to switch on the suggested tiers below, or clear the names to keep them off.</strong>}
            </p>
            <div className="mt-4 grid grid-cols-[2fr_1fr_1fr] gap-2 text-xs font-medium text-slate-500">
              <span>Tier name</span>
              <span>From (lifetime pts)</span>
              <span>Bonus points %</span>
            </div>
            <div className="mt-1 space-y-2">
              {rows.map((t, i) => (
                <div key={i} className="grid grid-cols-[2fr_1fr_1fr] gap-2">
                  <Input name={`tierName${i}`} defaultValue={t.name} placeholder={i === rows.length - 1 ? "Add a tier" : ""} aria-label="Tier name" />
                  <Input name={`tierMin${i}`} inputMode="numeric" defaultValue={t.name ? t.minPoints : ""} aria-label="Lifetime points" />
                  <Input name={`tierBonus${i}`} inputMode="numeric" defaultValue={t.name ? t.bonusPct : ""} aria-label="Bonus percent" />
                </div>
              ))}
            </div>
          </Card>
          <Card title="Welcome bonus">
            <Field label="Points for joining" hint="Given once when someone signs up on your Join rewards page. 0 = off.">
              <Input name="joinBonusPoints" inputMode="numeric" defaultValue={org.joinBonusPoints} />
            </Field>
          </Card>
          <Button className="w-full">Save program</Button>
        </form>

        <Card title="Rewards menu">
          <p className="text-sm text-slate-600">
            Give customers more to aim for, like a free drink or a free dessert. They see these on their card, and staff redeem them
            from the customer&apos;s page. The {formatMoney(org.rewardValueCents, auth.org.currency)} off reward always stays available too.
          </p>
          {rewards.length > 0 && (
            <ul className="mt-4 divide-y divide-slate-100 text-sm">
              {rewards.map((r) => (
                <li key={r.id} className="flex items-center justify-between py-2">
                  <span>
                    {r.name} <span className="text-slate-400">· {r.pointsCost.toLocaleString()} pts</span>
                  </span>
                  <form action={removeReward}>
                    <input type="hidden" name="id" value={r.id} />
                    <button className="text-xs font-medium text-red-600 hover:underline">Remove</button>
                  </form>
                </li>
              ))}
            </ul>
          )}
          <form action={addReward} className="mt-4 grid grid-cols-[2fr_1fr_auto] items-end gap-2 border-t border-slate-100 pt-4">
            <Field label="Reward">
              <Input name="name" placeholder="Free coffee" />
            </Field>
            <Field label="Points">
              <Input name="pointsCost" inputMode="numeric" placeholder="500" />
            </Field>
            <Button variant="secondary">Add</Button>
          </form>
        </Card>
      </div>

      <form action={saveCounterSettings} className="mt-6">
        <Card title="At the counter (staff scanner)">
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Points per visit check-in" hint="One tap in the scanner, no purchase needed (like a punch card). 0 turns check-ins off.">
              <Input name="visitPoints" inputMode="numeric" defaultValue={org.visitPoints} />
            </Field>
            <Field label="Hours between check-ins" hint="Stops the same customer checking in twice in a row. 0 = no limit.">
              <Input name="visitCooldownHours" inputMode="numeric" defaultValue={org.visitCooldownHours} />
            </Field>
            <label className="flex items-start gap-3 rounded-xl bg-slate-50 p-3 text-sm ring-1 ring-slate-200">
              <input type="checkbox" name="requireReceiptPhoto" defaultChecked={org.requireReceiptPhoto} className="mt-0.5" />
              <span>
                <span className="font-medium text-slate-900">Require a receipt photo for purchases</span>
                <span className="block text-slate-500">Staff must snap the receipt before adding points. Photos show in Staff activity.</span>
              </span>
            </label>
            <label className="flex items-start gap-3 rounded-xl bg-slate-50 p-3 text-sm ring-1 ring-slate-200">
              <input type="checkbox" name="scannerReviewPrompt" defaultChecked={org.scannerReviewPrompt} className="mt-0.5" />
              <span>
                <span className="font-medium text-slate-900">Prompt staff to ask for a review</span>
                <span className="block text-slate-500">After a purchase or check-in, the scanner offers to text the customer a review link (once a month at most).</span>
              </span>
            </label>
          </div>
          <Button className="mt-4">Save counter settings</Button>
        </Card>
      </form>
    </>
  );
}
