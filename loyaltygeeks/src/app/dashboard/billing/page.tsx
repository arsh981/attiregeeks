import { redirect } from "next/navigation";
import { getAuth } from "@/lib/auth";
import { flashFrom } from "@/lib/forms";
import { PLANS, PLAN_IDS, formatPlanPrice, statusGivesAccess } from "@/lib/plans";
import { Icon } from "@/components/icons";
import { Badge, Button, Card, Flash, PageHeader, cx } from "@/components/ui";
import { billingEnabled, locationCount } from "@/server/billing";
import { choosePlanAction, openPortalAction } from "./actions";

const STATUS: Record<string, { label: string; tone: "green" | "amber" | "red" | "gray" }> = {
  active: { label: "Active", tone: "green" },
  trialing: { label: "Trial", tone: "green" },
  past_due: { label: "Payment due", tone: "amber" },
  unpaid: { label: "Unpaid", tone: "red" },
  canceled: { label: "Cancelled", tone: "gray" },
  incomplete: { label: "Waiting for payment", tone: "amber" },
};

export default async function BillingPage({ searchParams }: PageProps<"/dashboard/billing">) {
  // Not requireAuth: owners must reach this page after their trial ends.
  const auth = await getAuth();
  if (!auth) redirect("/login");
  if (auth.role !== "owner") redirect(`/dashboard?error=${encodeURIComponent("Only the owner can manage billing")}`);
  const flash = flashFrom(await searchParams);
  const o = auth.org;
  if (o.freeViaClover) {
    return (
      <>
        <PageHeader title="Plan & billing" subtitle="Your plan and what it costs." />
        <Flash {...flash} />
        <Card title="Your plan" actions={<Badge tone="green">Free with Clover</Badge>}>
          <p className="text-sm text-slate-600">
            You joined LoyaltyGeeks through the Clover App Market, so everything is free for your business, at every location. There&apos;s
            nothing to pay and no card to add.
          </p>
        </Card>
      </>
    );
  }
  const locations = await locationCount(o.id);
  const subscribed = !!o.stripeSubscriptionId && statusGivesAccess(o.subscriptionStatus);
  const current = subscribed ? o.billingPlan : null;
  const status = o.subscriptionStatus ? STATUS[o.subscriptionStatus] ?? { label: o.subscriptionStatus, tone: "gray" as const } : null;

  let summary: string;
  if (subscribed && current && current in PLANS) {
    const p = PLANS[current as keyof typeof PLANS];
    summary = `${p.name}: ${formatPlanPrice(p.priceCents * locations)}/month for ${locations} location${locations === 1 ? "" : "s"}.`;
    if (o.currentPeriodEnd) summary += ` Renews ${o.currentPeriodEnd.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}.`;
  } else if (o.plan === "active") {
    summary = "Full access is on for your business. No payment is needed right now.";
  } else if (!auth.access) {
    summary = "Your free trial has ended. Pick a plan to switch everything back on. Your data is safe.";
  } else if (auth.trialDaysLeft !== null) {
    summary = `You're on a free trial with ${auth.trialDaysLeft} day${auth.trialDaysLeft === 1 ? "" : "s"} left.`;
  } else {
    summary = "You're on a free trial.";
  }

  return (
    <>
      <PageHeader title="Plan & billing" subtitle="Plans are billed monthly per location. Cancel any time." />
      <Flash {...flash} />
      <Card
        className="mb-6"
        title="Your plan"
        actions={status && subscribed ? <Badge tone={status.tone}>{status.label}</Badge> : <Badge tone="gray">{o.plan === "active" ? "Full access" : "Free trial"}</Badge>}
      >
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <p className="text-slate-600">{summary}</p>
          {o.stripeCustomerId && billingEnabled() && (
            <form action={openPortalAction}>
              <Button variant="secondary">Manage billing & invoices</Button>
            </form>
          )}
        </div>
        {o.subscriptionStatus === "past_due" && (
          <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 ring-1 ring-amber-200">
            Your last payment didn&apos;t go through. Update your card under Manage billing to avoid losing access.
          </p>
        )}
      </Card>

      {!billingEnabled() ? (
        <Card>
          <p className="text-sm text-slate-500">Online billing isn&apos;t switched on yet. Contact us to choose a plan.</p>
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          {PLAN_IDS.map((id) => {
            const p = PLANS[id];
            const isCurrent = current === id;
            const popular = id === "growth";
            return (
              <div
                key={id}
                className={cx(
                  "relative flex flex-col rounded-2xl bg-white p-6 shadow-card ring-1",
                  popular ? "ring-2 ring-brand-500" : "ring-slate-900/5",
                )}
              >
                {popular && (
                  <span className="bg-brand-gradient absolute -top-3 left-6 rounded-full px-3 py-0.5 text-xs font-semibold text-white">Most popular</span>
                )}
                <h3 className="text-lg font-bold text-slate-900">{p.name}</h3>
                <p className="mt-1 text-sm text-slate-500">{p.blurb}</p>
                <p className="mt-4">
                  <span className="text-3xl font-bold tracking-tight text-slate-900">{formatPlanPrice(p.priceCents)}</span>
                  <span className="text-sm text-slate-500"> /location/month</span>
                </p>
                {locations > 1 && (
                  <p className="mt-1 text-xs text-slate-500">
                    {formatPlanPrice(p.priceCents * locations)}/month for your {locations} locations
                  </p>
                )}
                <ul className="mt-5 flex-1 space-y-2 text-sm text-slate-700">
                  {p.features.map((f) => (
                    <li key={f} className="flex items-start gap-2">
                      <Icon name="check" className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" /> {f}
                    </li>
                  ))}
                </ul>
                <form action={choosePlanAction} className="mt-6">
                  <input type="hidden" name="plan" value={id} />
                  <Button className="w-full" variant={isCurrent ? "secondary" : popular ? "primary" : "secondary"} disabled={isCurrent}>
                    {isCurrent ? "Current plan" : subscribed ? `Switch to ${p.name}` : `Choose ${p.name}`}
                  </Button>
                </form>
              </div>
            );
          })}
        </div>
      )}
      <p className="mt-6 text-xs text-slate-400">Prices in Canadian dollars (CAD). Taxes may apply. Payments are processed securely by Stripe.</p>
    </>
  );
}
