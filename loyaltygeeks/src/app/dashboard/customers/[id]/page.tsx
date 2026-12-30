import { PendingButton } from "@/components/pending-button";
import { notFound } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireAuth } from "@/lib/auth";
import { flashFrom } from "@/lib/forms";
import { formatMoney, nextRewardText, rewardOptions, tierFor } from "@/lib/loyalty";
import { getRewards } from "@/server/customers";
import { getLocations } from "@/server/queries";
import { Badge, Button, Card, Field, Flash, Input, PageHeader, Select, Stars, Stat, Table, Td } from "@/components/ui";
import { addCustomerPurchase, adjustPoints, redeemReward, requestReview, sendCardLink, updateCustomer } from "../../actions";
import { cardUrl, walletStatus } from "@/server/wallet";
import { deliveryConfigured } from "@/server/messaging";
import { TakeBack } from "@/components/take-back";
import { StatusBadge } from "../../orders/status";
import { giveCredit, takeBack } from "../../counter-actions";
import { getCardExtras, shortDate } from "@/server/features";
import { ACTION_LABELS, listActivity, listGiftCards } from "@/server/staff";

export default async function CustomerPage({ params, searchParams }: PageProps<"/dashboard/customers/[id]">) {
  const auth = await requireAuth();
  const { id } = await params;
  const flash = flashFrom(await searchParams);
  const [c] = await db
    .select()
    .from(schema.customers)
    .where(and(eq(schema.customers.id, id), eq(schema.customers.orgId, auth.org.id)));
  if (!c) notFound();

  const [ledger, orders, reviews, msgs, locations] = await Promise.all([
    db
      .select({ t: schema.pointsTransactions, location: schema.locations.name })
      .from(schema.pointsTransactions)
      .leftJoin(schema.locations, eq(schema.locations.id, schema.pointsTransactions.locationId))
      .where(eq(schema.pointsTransactions.customerId, id))
      .orderBy(desc(schema.pointsTransactions.createdAt))
      .limit(50),
    db
      .select({ o: schema.orders, location: schema.locations.name, clover: schema.cloverOrders.id })
      .from(schema.orders)
      .innerJoin(schema.locations, eq(schema.locations.id, schema.orders.locationId))
      .leftJoin(schema.cloverOrders, eq(schema.cloverOrders.orderId, schema.orders.id))
      .where(eq(schema.orders.customerId, id))
      .orderBy(desc(schema.orders.createdAt))
      .limit(20),
    db.select().from(schema.reviews).where(eq(schema.reviews.customerId, id)).orderBy(desc(schema.reviews.createdAt)),
    db.select().from(schema.messages).where(eq(schema.messages.customerId, id)).orderBy(desc(schema.messages.createdAt)).limit(20),
    getLocations(auth),
  ]);
  const [counter, gifts] = await Promise.all([listActivity({ orgId: auth.org.id, customerId: id, limit: 30 }), listGiftCards(auth.org.id, { customerId: id })]);
  const org = auth.org;
  const canTakeBack = (locationId: string | null) => auth.role !== "staff" && (!auth.locationScope || auth.locationScope === locationId);
  const extras = await getCardExtras(org, c);
  const extraFacts = [
    ...(extras.offers ?? []).map((o) => ["Offer", `${o.title}, until ${shortDate(o.expiresAt)}`]),
    ...(extras.stamps ? [["Stamp card", `${extras.stamps.have} of ${extras.stamps.needed} stamps`]] : []),
    ...(extras.vip ? [[extras.vip.name, extras.vip.expiresAt ? `Until ${shortDate(extras.vip.expiresAt)}` : "Not a member"]] : []),
    ...(extras.birthday?.ready ? [["Birthday today", `${extras.birthday.percent}% off, not used yet`]] : []),
    ...extras.challenges.map((x) => [x.name, x.label]),
  ];
  const wallet = walletStatus();
  const delivery = deliveryConfigured();
  const cardMessage = `Here's your ${auth.org.name} rewards card: ${cardUrl(c.id)}`;
  const options = rewardOptions(org, await getRewards(org.id));
  const canRedeem = options.some((o) => o.cost <= c.pointsBalance);
  const tier = tierFor(c.lifetimePoints, org.tiers);

  return (
    <>
      <PageHeader title={c.name ?? "Unnamed customer"} subtitle={[c.phone, c.email].filter(Boolean).join(" · ")} />
      <Flash {...flash} />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat
          label="Points"
          value={c.pointsBalance.toLocaleString()}
          hint={nextRewardText(c.pointsBalance, options)}
        />
        <Stat label="Visits" value={c.visitCount} hint={c.lastVisitAt ? `Last ${c.lastVisitAt.toLocaleDateString()}` : "No visits yet"} />
        <Stat label="Lifetime spend" value={formatMoney(c.totalSpentCents, auth.org.currency)} />
        <Stat
          label="Lifetime points"
          value={c.lifetimePoints.toLocaleString()}
          hint={tier.tier || tier.next ? `${tier.tier?.name ?? "Member"}${tier.next ? ` · ${tier.toNext.toLocaleString()} to ${tier.next.name}` : ""}` : undefined}
        />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title="Orders">
            <Table head={["#", "Location", "Channel", "Status", "Total", "Points", ""]}>
              {orders.map(({ o, location, clover }) => (
                <tr key={o.id}>
                  <Td>{o.number}</Td>
                  <Td>{location}</Td>
                  <Td>{o.channel === "online" ? "Online" : "In store"}</Td>
                  <Td>
                    <StatusBadge status={o.status} />
                  </Td>
                  <Td>{formatMoney(o.totalCents, auth.org.currency)}</Td>
                  <Td>
                    <span className={o.status === "cancelled" ? "text-slate-400 line-through" : undefined}>+{o.pointsEarned}</span>
                  </Td>
                  <Td>
                    {canTakeBack(o.locationId) && o.channel === "in_store" && o.status === "completed" && !clover && (
                      <TakeBack action={takeBack} fields={{ orderId: o.id, from: `/dashboard/customers/${c.id}` }} points={o.pointsEarned} />
                    )}
                  </Td>
                </tr>
              ))}
            </Table>
          </Card>
          <Card title="Points history">
            <Table head={["Date", "Type", "Points", "Where / note"]}>
              {ledger.map(({ t, location }) => (
                <tr key={t.id}>
                  <Td>{t.createdAt.toLocaleDateString()}</Td>
                  <Td>
                    <Badge tone={t.points > 0 ? "green" : "amber"}>{t.type}</Badge>
                  </Td>
                  <Td className={t.points > 0 ? "text-emerald-700" : "text-amber-700"}>{t.points > 0 ? `+${t.points}` : t.points}</Td>
                  <Td>{[location, t.note].filter(Boolean).join(" · ")}</Td>
                </tr>
              ))}
            </Table>
          </Card>
          {counter.length > 0 && (
            <Card title="At the counter">
              <Table head={["When", "What", "Team member", "Amount", "Receipt", ""]}>
                {counter.map((a) => (
                  <tr key={a.id}>
                    <Td className="whitespace-nowrap">{a.createdAt.toLocaleDateString()}</Td>
                    <Td>
                      {ACTION_LABELS[a.action]}
                      {a.locationName && <div className="text-xs text-slate-500">{a.locationName}</div>}
                    </Td>
                    <Td>{a.staffName ?? "—"}</Td>
                    <Td className="whitespace-nowrap">
                      {a.points !== 0 && <div>{`${a.points > 0 ? "+" : ""}${a.points.toLocaleString()} pts`}</div>}
                      {a.amountCents !== 0 && <div className="text-slate-500">{formatMoney(a.amountCents, auth.org.currency)}</div>}
                    </Td>
                    <Td>
                      {a.hasReceipt && auth.role !== "staff" ? (
                        <a href={`${process.env.BASE_PATH ?? ""}/api/receipts/${a.id}`} target="_blank" className="text-brand-600 hover:underline">
                          View
                        </a>
                      ) : (
                        "—"
                      )}
                    </Td>
                    <Td>
                      {a.status === "reversed" ? (
                        <Badge>taken back</Badge>
                      ) : (
                        // Purchases have theirs in the Orders list above.
                        a.action === "visit" &&
                        canTakeBack(a.locationId) && (
                          <TakeBack action={takeBack} fields={{ actionId: a.id, from: `/dashboard/customers/${c.id}` }} points={a.points} />
                        )
                      )}
                    </Td>
                  </tr>
                ))}
              </Table>
            </Card>
          )}
          {reviews.length > 0 && (
            <Card title="Reviews">
              {reviews.map((r) => (
                <div key={r.id} className="border-b border-slate-100 py-2 last:border-0">
                  <Stars n={r.rating} /> <span className="text-sm text-slate-600">{r.body}</span>
                </div>
              ))}
            </Card>
          )}
          <Card title="Messages sent">
            {msgs.length === 0 ? (
              <p className="text-sm text-slate-500">None yet.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {msgs.map((m) => (
                  <li key={m.id}>
                    <span className="text-slate-400">{m.createdAt.toLocaleDateString()}</span> <Badge>{m.automationType ?? m.channel}</Badge> {m.body}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          {extraFacts.length > 0 && (
            <Card title="Offers and extras">
              <dl className="space-y-2 text-sm">
                {extraFacts.map(([k, v], i) => (
                  <div key={i} className="flex justify-between gap-4">
                    <dt className="text-slate-500">{k}</dt>
                    <dd className="text-right font-medium text-slate-900">{v}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-3 text-xs text-slate-500">Use or sell these from the customer&apos;s page in the staff scanner.</p>
            </Card>
          )}
          <Card title="Loyalty card">
            <p className="text-sm text-slate-500">
              {wallet.apple || wallet.google
                ? `The customer's card, with ${[wallet.apple && "Apple Wallet", wallet.google && "Google Wallet"].filter(Boolean).join(" and ")} buttons. Points on it update by themselves.`
                : "The customer's card with their points and QR code. Wallet buttons appear once Apple or Google Wallet is set up."}
            </p>
            <Input readOnly value={cardUrl(c.id)} className="mt-3 font-mono text-xs" aria-label="Card link" />
            <div className="mt-3 flex flex-wrap gap-2">
              <a href={cardUrl(c.id)} target="_blank" rel="noreferrer" className="text-sm font-medium text-brand-600 hover:underline">
                Open card
              </a>
              {c.phone && (
                // Opens Messages on the phone/Mac with the link filled in. Works without a texting provider.
                <a
                  href={`sms:${c.phone}?&body=${encodeURIComponent(cardMessage)}`}
                  className="text-sm font-medium text-brand-600 hover:underline"
                >
                  Text from my phone
                </a>
              )}
              {c.email && (
                <a
                  href={`mailto:${c.email}?subject=${encodeURIComponent(`Your ${auth.org.name} rewards card`)}&body=${encodeURIComponent(cardMessage)}`}
                  className="text-sm font-medium text-brand-600 hover:underline"
                >
                  Email from my app
                </a>
              )}
              {c.phone && delivery.sms && (
                <form action={sendCardLink}>
                  <input type="hidden" name="id" value={c.id} />
                  <input type="hidden" name="channel" value="sms" />
                  <PendingButton className="text-sm font-medium text-brand-600 hover:underline">Send text automatically</PendingButton>
                </form>
              )}
              {c.email && delivery.email && (
                <form action={sendCardLink}>
                  <input type="hidden" name="id" value={c.id} />
                  <input type="hidden" name="channel" value="email" />
                  <PendingButton className="text-sm font-medium text-brand-600 hover:underline">Send email automatically</PendingButton>
                </form>
              )}
            </div>
          </Card>
          <Card title="Add purchase">
            <form action={addCustomerPurchase} className="space-y-3">
              <input type="hidden" name="id" value={c.id} />
              <Input name="amount" inputMode="decimal" required placeholder="Amount, e.g. 12.50" aria-label="Purchase amount" />
              <Select name="locationId" aria-label="Location">
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </Select>
              <Button className="w-full">Add points</Button>
            </form>
          </Card>
          <Card title="Rewards">
            <form action={redeemReward} className="space-y-3">
              <input type="hidden" name="id" value={c.id} />
              <Select name="locationId">
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </Select>
              <Select name="rewardId" aria-label="Reward">
                {options.map((o) => (
                  <option key={o.id ?? "standard"} value={o.id ?? ""} disabled={o.cost > c.pointsBalance}>
                    {o.label} ({o.cost.toLocaleString("en-US")} pts)
                  </option>
                ))}
              </Select>
              <Button className="w-full" disabled={!canRedeem}>
                Redeem reward
              </Button>
            </form>
            {auth.role !== "staff" && (
              <form action={adjustPoints} className="mt-4 space-y-2 border-t border-slate-100 pt-4">
                <input type="hidden" name="id" value={c.id} />
                <Field label="Adjust points" hint="Use a minus sign to remove points.">
                  <Input name="points" inputMode="numeric" placeholder="100" />
                </Field>
                <Input name="note" placeholder="Reason (optional)" />
                <Button variant="secondary" className="w-full">
                  Apply
                </Button>
              </form>
            )}
          </Card>
          <Card title="Store credit & gift cards">
            <div className="flex items-baseline justify-between">
              <span className="text-sm text-slate-500">Store credit</span>
              <span className="text-2xl font-bold text-slate-900">{formatMoney(c.creditCents, auth.org.currency)}</span>
            </div>
            {gifts.length > 0 && (
              <ul className="mt-3 divide-y divide-slate-100 text-sm">
                {gifts.map(({ card }) => (
                  <li key={card.id} className="flex justify-between py-1.5">
                    <span className="font-mono text-xs tracking-wider text-slate-600">{card.code}</span>
                    <span className={card.disabledAt ? "text-slate-400 line-through" : "font-medium"}>{formatMoney(card.balanceCents, auth.org.currency)}</span>
                  </li>
                ))}
              </ul>
            )}
            {auth.role !== "staff" && (
              <form action={giveCredit} className="mt-4 space-y-2 border-t border-slate-100 pt-4">
                <input type="hidden" name="customerId" value={c.id} />
                <input type="hidden" name="from" value={`/dashboard/customers/${c.id}`} />
                <div className="grid grid-cols-[1fr_2fr] gap-2">
                  <Input name="amount" inputMode="decimal" required placeholder="5.00" aria-label="Credit amount" />
                  <Input name="note" placeholder="Reason" aria-label="Reason" />
                </div>
                <Button variant="secondary" className="w-full">
                  Add store credit
                </Button>
              </form>
            )}
          </Card>
          <Card title="Profile">
            <form action={updateCustomer} className="space-y-3">
              <input type="hidden" name="id" value={c.id} />
              <Field label="Name">
                <Input name="name" defaultValue={c.name ?? ""} />
              </Field>
              <Field label="Birthday">
                <Input name="birthday" type="date" defaultValue={c.birthday ?? ""} />
              </Field>
              <Field label="Tags" hint="Comma separated, e.g. vip, catering">
                <Input name="tags" defaultValue={c.tags.join(", ")} />
              </Field>
              {c.unsubscribedAt ? (
                <p className="rounded bg-red-50 p-2 text-xs text-red-700">
                  Unsubscribed on {c.unsubscribedAt.toLocaleDateString()}. Only the customer can opt back in (at checkout).
                </p>
              ) : (
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="optIn" defaultChecked={c.marketingOptIn} /> Agreed to receive offers
                </label>
              )}
              <Button variant="secondary" className="w-full">
                Save profile
              </Button>
            </form>
          </Card>
          <Card title="Ask for a review">
            <form action={requestReview}>
              <input type="hidden" name="id" value={c.id} />
              <Button variant="secondary" className="w-full">
                Send review request
              </Button>
            </form>
          </Card>
        </div>
      </div>
    </>
  );
}
