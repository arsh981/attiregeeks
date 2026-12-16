import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { flashFrom } from "@/lib/forms";
import { formatMoney, tierFor } from "@/lib/loyalty";
import { getRewards } from "@/server/customers";
import { getLocations } from "@/server/queries";
import { isUuid } from "@/server/wallet";
import { addPurchase, redeem } from "../../actions";
import { scannerAuth } from "../../auth";

const btn = "w-full rounded-xl px-4 py-3 text-sm font-semibold disabled:opacity-40";

async function Customer({ params, searchParams }: PageProps<"/scanner/c/[id]">) {
  const { id } = await params;
  const auth = await scannerAuth(`/scanner/c/${id}`);
  if (!isUuid(id)) notFound();
  const [c] = await db
    .select()
    .from(schema.customers)
    .where(and(eq(schema.customers.id, id), eq(schema.customers.orgId, auth.org.id)));
  if (!c) notFound();
  const { msg, error } = flashFrom(await searchParams);
  const org = auth.org;
  const [locations, rewards] = await Promise.all([getLocations(auth), getRewards(org.id)]);
  const t = tierFor(c.lifetimePoints, org.tiers);
  const options = [
    { id: "", label: `${formatMoney(org.rewardValueCents)} off`, cost: org.rewardThreshold },
    ...rewards.map((r) => ({ id: r.id, label: r.name, cost: r.pointsCost })),
  ];
  const locationField =
    locations.length === 1 ? (
      <input type="hidden" name="locationId" value={locations[0]!.id} />
    ) : (
      <select name="locationId" className="w-full rounded-xl bg-white/10 px-3 py-3 text-sm" aria-label="Location">
        {locations.map((l) => (
          <option key={l.id} value={l.id} className="text-slate-900">
            {l.name}
          </option>
        ))}
      </select>
    );

  return (
    <div className="mx-auto flex max-w-md flex-col gap-4 px-4 pt-6 pb-10">
      <Link href="/scanner" className="text-sm text-white/60">
        ← Scan another card
      </Link>
      {msg && <p className="rounded-2xl bg-emerald-500/20 p-3 text-sm font-medium text-emerald-100 ring-1 ring-emerald-400/40">{msg}</p>}
      {error && <p className="rounded-2xl bg-red-500/20 p-3 text-sm text-red-100 ring-1 ring-red-400/40">{error}</p>}

      <div className="bg-brand-gradient rounded-3xl p-5">
        <div className="flex items-center justify-between">
          <div className="text-lg font-semibold">{c.name || c.phone || c.email || "Customer"}</div>
          {t.tier && <span className="rounded-full bg-white/20 px-3 py-0.5 text-xs font-semibold uppercase">{t.tier.name}</span>}
        </div>
        <div className="mt-4 text-xs tracking-wider text-white/70 uppercase">Points</div>
        <div className="text-5xl font-bold">{c.pointsBalance.toLocaleString("en-US")}</div>
        <div className="mt-2 text-xs text-white/70">
          {c.visitCount} visits
          {t.next && ` · ${t.toNext.toLocaleString("en-US")} pts to ${t.next.name}`}
          {t.tier && t.tier.bonusPct > 0 && ` · +${t.tier.bonusPct}% points`}
        </div>
      </div>

      <form action={addPurchase} className="space-y-2 rounded-3xl bg-white/5 p-4 ring-1 ring-white/10">
        <input type="hidden" name="id" value={c.id} />
        <div className="text-sm font-semibold">Add purchase</div>
        <input
          name="amount"
          inputMode="decimal"
          required
          placeholder="Amount, e.g. 12.50"
          className="w-full rounded-xl bg-white/10 px-4 py-3 text-lg placeholder:text-white/40 focus:ring-2 focus:ring-violet-400 focus:outline-none"
        />
        {locationField}
        <button className={`${btn} bg-violet-500`}>Add points</button>
      </form>

      <div className="space-y-2 rounded-3xl bg-white/5 p-4 ring-1 ring-white/10">
        <div className="text-sm font-semibold">Redeem</div>
        {options.map((o) => (
          <form key={o.id || "standard"} action={redeem}>
            <input type="hidden" name="id" value={c.id} />
            <input type="hidden" name="rewardId" value={o.id} />
            <input type="hidden" name="label" value={o.label} />
            {locations.length === 1 ? (
              <input type="hidden" name="locationId" value={locations[0]!.id} />
            ) : (
              <input type="hidden" name="locationId" value={auth.locationScope ?? locations[0]?.id ?? ""} />
            )}
            <button className={`${btn} flex items-center justify-between bg-white/10`} disabled={o.cost > c.pointsBalance}>
              <span>{o.label}</span>
              <span className="text-white/60">{o.cost.toLocaleString("en-US")} pts</span>
            </button>
          </form>
        ))}
      </div>
    </div>
  );
}

export default function ScannerCustomerPage(props: PageProps<"/scanner/c/[id]">) {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-white/60">Loading…</div>}>
      <Customer {...props} />
    </Suspense>
  );
}
