import Link from "next/link";
import { requireAuth } from "@/lib/auth";
import { flashFrom } from "@/lib/forms";
import { formatMoney } from "@/lib/loyalty";
import { getLocations } from "@/server/queries";
import { customersWithCredit, giftCardTotals, listGiftCards } from "@/server/staff";
import { GiftCardArt, giftCardUrl } from "@/components/gift-card";
import { Badge, Button, Card, Empty, Field, Flash, Input, PageHeader, Select, Stat, Table, Td } from "@/components/ui";
import { cancelGift, giveCredit, issueGiftCard } from "../counter-actions";

const TZ = process.env.BUSINESS_TIME_ZONE || "America/Vancouver";

/** Gift cards sold and store credit owed, with tools to issue both. */
export default async function GiftCardsPage({ searchParams }: PageProps<"/dashboard/gift-cards">) {
  const auth = await requireAuth("manager");
  const flash = flashFrom(await searchParams);
  const [totals, cards, credit, locations] = await Promise.all([
    giftCardTotals(auth.org.id),
    listGiftCards(auth.org.id),
    customersWithCredit(auth.org.id),
    getLocations(auth),
  ]);
  const newest = cards[0];
  const isOwner = auth.role === "owner";
  const locationField =
    locations.length > 1 ? (
      <Field label="Location">
        <Select name="locationId" defaultValue={auth.locationScope ?? locations[0]?.id}>
          {locations.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </Select>
      </Field>
    ) : null;

  return (
    <>
      <PageHeader
        title="Gift cards & store credit"
        subtitle="Sell gift cards at the till with the staff scanner or issue them here. Store credit lives on the customer and is spent at the counter."
      />
      <Flash {...flash} />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Gift cards sold" value={formatMoney(totals.soldCents, auth.org.currency)} hint={`${totals.cards} cards`} icon="card" />
        <Stat label="Unspent gift card balance" value={formatMoney(totals.outstandingCents, auth.org.currency)} hint="What customers can still spend" icon="wallet" tone="amber" />
        <Stat label="Store credit owed" value={formatMoney(totals.creditCents, auth.org.currency)} hint={`${totals.creditCustomers} customers`} icon="coins" tone="green" />
        <Stat
          label="Redeemed so far"
          value={formatMoney(Math.max(0, totals.soldCents - totals.outstandingCents), auth.org.currency)}
          hint="Gift card money already used"
          icon="check"
          tone="sky"
        />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title="Gift cards">
            {cards.length === 0 ? (
              <Empty>No gift cards yet. Sell one from the scanner&apos;s Gift cards tab or issue one here.</Empty>
            ) : (
              <Table head={["Code", "Balance", "Customer", "Sold", ""]}>
                {cards.map(({ card, customerName, locationName }) => (
                  <tr key={card.id}>
                    <Td>
                      <a href={giftCardUrl(card.code)} target="_blank" className="font-mono text-sm tracking-wider text-brand-700 hover:underline">
                        {card.code}
                      </a>
                    </Td>
                    <Td>
                      <span className="font-semibold text-slate-900">{formatMoney(card.balanceCents, auth.org.currency)}</span>
                      <span className="text-slate-400"> / {formatMoney(card.initialCents, auth.org.currency)}</span>
                      <div>
                        {card.disabledAt ? (
                          <Badge tone="red">Cancelled</Badge>
                        ) : card.balanceCents === 0 ? (
                          <Badge>Used up</Badge>
                        ) : (
                          <Badge tone="green">Active</Badge>
                        )}
                      </div>
                    </Td>
                    <Td>
                      {card.customerId ? (
                        <Link href={`/dashboard/customers/${card.customerId}`} className="text-brand-600 hover:underline">
                          {customerName}
                        </Link>
                      ) : (
                        <span className="text-slate-400">Not linked</span>
                      )}
                    </Td>
                    <Td className="whitespace-nowrap text-slate-500">
                      {card.createdAt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: TZ })}
                      {locationName && <div className="text-xs">{locationName}</div>}
                    </Td>
                    <Td>
                      {isOwner && !card.disabledAt && card.balanceCents > 0 && (
                        <form action={cancelGift}>
                          <input type="hidden" name="id" value={card.id} />
                          <Button variant="danger" className="px-2.5 py-1 text-xs">
                            Cancel
                          </Button>
                        </form>
                      )}
                    </Td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>

          <Card title="Customers with store credit">
            {credit.length === 0 ? (
              <Empty>No one has store credit right now.</Empty>
            ) : (
              <Table head={["Customer", "Credit", "Last visit"]}>
                {credit.map((c) => (
                  <tr key={c.id}>
                    <Td>
                      <Link href={`/dashboard/customers/${c.id}`} className="font-medium text-brand-600 hover:underline">
                        {c.name ?? c.phone ?? c.email}
                      </Link>
                    </Td>
                    <Td className="font-semibold">{formatMoney(c.creditCents, auth.org.currency)}</Td>
                    <Td className="text-slate-500">{c.lastVisitAt ? c.lastVisitAt.toLocaleDateString("en-US", { timeZone: TZ }) : "—"}</Td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          {newest && (
            <GiftCardArt
              business={auth.org.name}
              code={newest.card.code}
              balanceCents={newest.card.balanceCents}
              initialCents={newest.card.initialCents}
              cancelled={!!newest.card.disabledAt}
              currency={auth.org.currency}
            />
          )}
          <Card title="Issue a gift card">
            <form action={issueGiftCard} className="space-y-3">
              <Field label="Amount">
                <Input name="amount" inputMode="decimal" required placeholder="25.00" />
              </Field>
              <Field label="Customer (optional)" hint="Phone or email of an existing customer, so it shows on their profile.">
                <Input name="customer" placeholder="604 555 0101" />
              </Field>
              {locationField}
              <Button className="w-full">Issue gift card</Button>
            </form>
            <p className="mt-3 text-xs text-slate-500">Take payment first. The card&apos;s link and QR code work right away; send the link or print it.</p>
          </Card>
          <Card title="Give store credit">
            <form action={giveCredit} className="space-y-3">
              <Field label="Customer phone or email">
                <Input name="customer" required />
              </Field>
              <Field label="Amount">
                <Input name="amount" inputMode="decimal" required placeholder="5.00" />
              </Field>
              <Field label="Reason">
                <Input name="note" placeholder="Wrong order, refund, goodwill…" />
              </Field>
              {locationField}
              <Button variant="secondary" className="w-full">
                Add credit
              </Button>
            </form>
          </Card>
        </div>
      </div>
    </>
  );
}
