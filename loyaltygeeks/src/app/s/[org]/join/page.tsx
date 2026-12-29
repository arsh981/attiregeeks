import { notFound } from "next/navigation";
import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { currencySymbol, rewardOptions } from "@/lib/loyalty";
import { StoreHero } from "@/components/store-hero";
import { getRewards } from "@/server/customers";
import { findReferrer } from "@/server/extras";
import { getFeatures } from "@/server/features";
import { findStore } from "@/server/queries";
import { getStoreLook } from "@/server/store-look";
import { walletStatus } from "@/server/wallet";
import { JoinForm } from "./join-form";

/** Public "Join our rewards" page: a customer gets a loyalty card without ordering. */
export default async function JoinPage({ params, searchParams }: PageProps<"/s/[org]/join">) {
  const { org: slug } = await params;
  const [org] = await db.select().from(schema.organizations).where(and(eq(schema.organizations.slug, slug), isNull(schema.organizations.deletedAt)));
  if (!org) notFound();
  const { ref, store: storeSlug } = await searchParams;
  const store = await findStore(org.id, storeSlug);
  const invited = typeof ref === "string" && (await findReferrer(org.id, ref)) ? ref : undefined;
  const referral = invited ? (await getFeatures(org.id)).referrals.config : null;
  const levels = rewardOptions(org, await getRewards(org.id)).filter((r) => r.valueCents != null);
  const { apple, google } = walletStatus();
  const wallet = apple && google ? "Apple or Google Wallet" : apple ? "Apple Wallet" : google ? "Google Wallet" : null;
  return (
    <>
      <StoreHero
        look={await getStoreLook(org.id)}
        name={org.name}
        subtitle={<>Join our rewards: {org.pointsPerDollar} points for every {currencySymbol(org.currency)}1. {levels.map((l) => `${l.label} at ${l.cost.toLocaleString("en-US")} points`).join(", ")}.</>}
        back={{ href: `/s/${org.slug}`, label: "Order ahead" }}
      />
      <div className="relative mx-auto -mt-6 max-w-md px-4">
        <div className="rounded-3xl bg-white p-5 shadow-card ring-1 ring-slate-900/5 md:p-6">
          <h2 className="font-semibold">Get your rewards card</h2>
          <p className="mt-1 mb-4 text-sm text-slate-500">
            {wallet ? `Free. Add it to ${wallet} and your points update by themselves.` : "Free. Show it at the counter to earn points."}
          </p>
          {store && <p className="mb-4 text-sm text-slate-500">You&apos;re joining at {store.name}. Your card and points work at all our locations.</p>}
          {referral && (
            <p className="mb-4 rounded-2xl bg-brand-50 p-4 text-sm text-brand-900">
              A friend invited you. Join now and you both get points after your first purchase
              {referral.friendPoints > 0 && `: ${referral.friendPoints.toLocaleString("en-US")} for you`}.
            </p>
          )}
          <JoinForm orgSlug={org.slug} referrer={invited} store={store?.slug} />
        </div>
      </div>
    </>
  );
}
