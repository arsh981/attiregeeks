import { notFound } from "next/navigation";
import { Suspense } from "react";
import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { GiftCardArt } from "@/components/gift-card";
import { normalizeGiftCode } from "@/lib/scan";

/** What a customer sees when they open their gift card link: the card, balance and QR to show at the till. */
async function PublicGiftCard({ params }: PageProps<"/g/[code]">) {
  const code = normalizeGiftCode(decodeURIComponent((await params).code));
  if (!code) notFound();
  const rows = await db
    .select({ card: schema.giftCards, business: schema.organizations.name, currency: schema.organizations.currency })
    .from(schema.giftCards)
    .innerJoin(schema.organizations, eq(schema.organizations.id, schema.giftCards.orgId))
    .where(and(eq(schema.giftCards.code, code), isNull(schema.organizations.deletedAt)))
    .limit(2);
  // Codes are unique per business; if two businesses ever share one, show neither.
  if (rows.length !== 1) notFound();
  const { card, business, currency } = rows[0]!;
  return (
    <main className="bg-scanner flex min-h-dvh items-center justify-center px-4 py-10 text-white">
      <div className="w-full max-w-sm space-y-5">
        <GiftCardArt business={business} code={card.code} balanceCents={card.balanceCents} initialCents={card.initialCents} cancelled={!!card.disabledAt} currency={currency} />
        <p className="text-center text-sm text-white/60">Show this QR code at the counter to pay with your gift card.</p>
      </div>
    </main>
  );
}

export default function Page(props: PageProps<"/g/[code]">) {
  return (
    <Suspense>
      <PublicGiftCard {...props} />
    </Suspense>
  );
}

export const metadata = { title: "Gift card", robots: { index: false } };
