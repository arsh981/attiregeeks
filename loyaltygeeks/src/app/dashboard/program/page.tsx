import { PendingButton } from "@/components/pending-button";
import { requireAuth } from "@/lib/auth";
import { flashFrom } from "@/lib/forms";
import { cleanTiers, currencySymbol, MAX_REWARD_LEVELS, rewardOptions, SUGGESTED_TIERS } from "@/lib/loyalty";
import { getRewards } from "@/server/customers";
import { Button, Card, Field, Flash, Input, PageHeader } from "@/components/ui";
import { addReward, removeReward, saveLevels, saveProgram } from "../actions";
import { saveCounterSettings, savePointsSecurity } from "../counter-actions";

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
  const menu = await getRewards(org.id);
  const rewards = menu.filter((r) => r.valueCents == null);
  // Money-off levels, plus blank rows to add more.
  const levels = rewardOptions(org, menu).filter((r) => r.valueCents != null);
  const symbol = currencySymbol(org.currency);

  return (
    <>
      <PageHeader
        title="Loyalty program"
        subtitle={`Customers earn ${org.pointsPerDollar} points per ${symbol}1 (change that in Settings). Rewards: ${levels.map((l) => `${l.cost.toLocaleString("en-US")} points = ${l.label}`).join(", ")}.`}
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

        <div className="space-y-6">
        <Card title="Reward levels">
          <form action={saveLevels}>
            <p className="text-sm text-slate-600">
              Set how much customers get off as they save up more points, for example {symbol}5 off at 10,000 points and {symbol}10 off at
              20,000. They pick which one to use at the counter or on an online order. Clear a row to remove it.
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2 text-xs font-medium text-slate-500">
              <span>Points needed</span>
              <span>Amount off ({symbol})</span>
            </div>
            <div className="mt-1 space-y-2">
              {Array.from({ length: MAX_REWARD_LEVELS }, (_, i) => {
                const l = levels[i];
                return (
                  <div key={`${i}-${l?.cost}-${l?.valueCents}`} className="grid grid-cols-2 gap-2">
                    <Input
                      name={`levelPoints${i}`}
                      inputMode="numeric"
                      defaultValue={l ? l.cost.toLocaleString("en-US") : ""}
                      placeholder={i === levels.length ? "Add a level" : ""}
                      aria-label={`Level ${i + 1} points`}
                    />
                    <Input
                      name={`levelOff${i}`}
                      inputMode="decimal"
                      defaultValue={l?.valueCents != null ? (l.valueCents / 100).toFixed(2) : ""}
                      aria-label={`Level ${i + 1} amount off`}
                    />
                  </div>
                );
              })}
            </div>
            <Button className="mt-4 w-full">Save reward levels</Button>
          </form>
        </Card>
        <Card title="Free items">
          <p className="text-sm text-slate-600">
            Give customers something else to aim for, like a free drink or a free dessert. They see these on their card, and staff redeem them
            from the customer&apos;s page.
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
                    <PendingButton className="text-xs font-medium text-red-600 hover:underline">Remove</PendingButton>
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
      </div>

      <form action={savePointsSecurity} className="mt-6">
        <Card title="Points security">
          <label className="flex items-start gap-3 rounded-xl bg-slate-50 p-3 text-sm ring-1 ring-slate-200">
            <input type="checkbox" name="requireSaleProof" defaultChecked={org.requireSaleProof} className="mt-0.5" />
            <span>
              <span className="font-medium text-slate-900">Staff can only add points with a receipt</span>
              <span className="block text-slate-500">
                Every sale needs its receipt number, which works once, and staff also take a photo of the receipt. Staff can&apos;t give check-in
                points; managers still can.
              </span>
            </span>
          </label>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <Field
              label={`Staff sales over this amount wait for a manager (${symbol})`}
              hint="No points until you or a manager OK it in Staff activity. 0 = every sale waits. Blank = none wait because of the amount."
            >
              <Input
                name="approvalOver"
                inputMode="decimal"
                defaultValue={org.approvalOverCents == null ? "" : (org.approvalOverCents / 100).toFixed(2).replace(/\.00$/, "")}
              />
            </Field>
            <Field label="Sales one customer can earn on in 24 hours" hint="More than this waits for a manager too. 0 = no limit.">
              <Input name="maxSalesPerDay" inputMode="numeric" defaultValue={org.maxSalesPerDay} />
            </Field>
          </div>
          <Button className="mt-4">Save points security</Button>
        </Card>
      </form>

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
                <span className="font-medium text-slate-900">Managers and owners need a receipt photo too</span>
                <span className="block text-slate-500">Everyone who adds points in the scanner must snap the receipt. Photos show in Staff activity.</span>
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
