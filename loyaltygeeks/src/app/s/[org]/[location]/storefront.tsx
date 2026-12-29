"use client";

import { useActionState, useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { checkout, quoteDelivery, type CheckoutState } from "../../actions";
import { formatMoney, priceOrder, type LoyaltyRules, type RewardOption } from "@/lib/loyalty";
import { priceChoices, type Choice, type ItemOption } from "@/lib/menu-options";
import type { MenuPhotoUrls } from "@/lib/menu-photo";
import { CategoryNav } from "@/components/category-nav";
import { categoryId } from "@/lib/category-id";
import { Icon } from "@/components/icons";
import { inputCls } from "@/components/ui";

type Item = { id: string; name: string; description: string | null; priceCents: number; options: ItemOption[]; photo: MenuPhotoUrls | null };
type Line = { item: Item; choices: Choice[]; label: string | null; unitPriceCents: number; quantity: number };

const NO_ADDRESS = { street: "", unit: "", city: "", region: "", postalCode: "" };
const TIPS = [0, 10, 15, 20];

export function Storefront({
  orgSlug,
  locationSlug,
  groups,
  loyalty,
  rewards,
  payOnline,
  payAtPickup,
  currency,
  delivery,
  closedPanel,
}: {
  /** Set while the store is closed: the menu is only for looking at, and this shows in place of the cart. */
  closedPanel?: ReactNode;
  /** null = pickup only */
  delivery: { minOrderCents: number; country: "CA" | "US"; test: boolean } | null;
  payOnline: boolean;
  payAtPickup: boolean;
  orgSlug: string;
  locationSlug: string;
  groups: { name: string; items: Item[] }[];
  loyalty: LoyaltyRules;
  /** Money-off rewards that can be used on an online order, cheapest first. */
  rewards: RewardOption[];
  currency: string;
}) {
  const [cart, setCart] = useState<Record<string, { itemId: string; choices: Choice[]; quantity: number }>>({});
  const [viewing, setViewing] = useState<Item | null>(null);
  const [choosing, setChoosing] = useState<string | null>(null);
  // Kept here (not in the form) so an error doesn't wipe what they typed.
  const [who, setWho] = useState({ name: "", phone: "", email: "" });
  const [byDriver, setByDriver] = useState(false);
  const [address, setAddress] = useState(NO_ADDRESS);
  const [instructions, setInstructions] = useState("");
  const [tipPct, setTipPct] = useState(0);
  const [quote, setQuote] = useState<{ feeCents: number; etaMinutes: number | null } | null>(null);
  const [quoteError, setQuoteError] = useState("");
  const [quoting, startQuote] = useTransition();
  const [state, action, pending] = useActionState<CheckoutState, FormData>(async (prev, fd) => {
    const next = await checkout(prev, fd);
    if (next?.feeCents != null) setQuote({ feeCents: next.feeCents, etaMinutes: null });
    return next;
  }, {});
  const all = useMemo(() => new Map(groups.flatMap((g) => g.items).map((i) => [i.id, i])), [groups]);

  const lines = Object.entries(cart).flatMap(([key, l]): (Line & { key: string })[] => {
    const item = all.get(l.itemId);
    if (!item || l.quantity <= 0) return [];
    const { extraCents, label } = priceChoices(item.options, l.choices);
    return [{ key, item, choices: l.choices, label, unitPriceCents: item.priceCents + extraCents, quantity: l.quantity }];
  });
  const food = lines.reduce((n, l) => n + l.unitPriceCents * l.quantity, 0);
  const delivering = !!delivery && byDriver;
  const tipCents = delivering ? Math.round((food * tipPct) / 100) : 0;
  const totals = priceOrder(lines, loyalty, { deliveryFeeCents: delivering ? quote?.feeCents : 0, tipCents });
  const tooSmall = delivering && food < delivery.minOrderCents;

  /** Same item with the same choices shares one cart line. */
  const add = (itemId: string, d: number, choices: Choice[] = []) => {
    const key = `${itemId}|${choices.map((c) => `${c.group}=${c.choice}`).join("|")}`;
    setCart((c) => ({ ...c, [key]: { itemId, choices, quantity: Math.max(0, Math.min(50, (c[key]?.quantity ?? 0) + d)) } }));
  };
  const editAddress = (field: keyof typeof NO_ADDRESS, value: string) => {
    setAddress((a) => ({ ...a, [field]: value }));
    setQuote(null);
  };
  const checkPrice = () =>
    startQuote(async () => {
      setQuoteError("");
      const r = await quoteDelivery(orgSlug, locationSlug, address, food);
      if ("error" in r) setQuoteError(r.error);
      else setQuote(r);
    });

  // The "View order" bar steps aside once the order itself is on screen, so it never covers its button.
  const cartRef = useRef<HTMLElement>(null);
  const [cartInView, setCartInView] = useState(false);
  useEffect(() => {
    const seen = new IntersectionObserver(([e]) => setCartInView(e.isIntersecting), { rootMargin: "0px 0px -35% 0px" });
    if (cartRef.current) seen.observe(cartRef.current);
    return () => seen.disconnect();
  }, []);
  const count = lines.reduce((n, l) => n + l.quantity, 0);

  return (
    <div className="mt-4 grid gap-12 pb-24 lg:grid-cols-[1fr_360px] lg:pb-0">
      <div className="min-w-0">
        <CategoryNav look="tabs" names={groups.map((g) => g.name)} />
        <div className="space-y-14">
          {groups.length === 0 && <p className="text-slate-500">The menu is coming soon.</p>}
          {groups.map((g, n) => (
            <section key={n} id={categoryId(n)} className="scroll-mt-20">
              <h2 className="font-display border-b border-slate-900 pb-3 text-[28px] leading-tight text-balance md:text-4xl">{g.name}</h2>
              <ul className="grid gap-x-10 sm:grid-cols-2">
                {g.items.map((i) => {
                  const q = lines.reduce((n, l) => n + (l.item.id === i.id ? l.quantity : 0), 0);
                  const hasOptions = i.options.length > 0;
                  return (
                    <li key={i.id} className="flex flex-wrap gap-x-4 gap-y-4 border-b border-slate-200 py-5">
                      <div className="flex min-w-0 flex-1 flex-col">
                        <h3 className="text-[17px] font-medium leading-snug text-pretty">{i.name}</h3>
                        {i.description && <p className="mt-1 line-clamp-2 text-sm leading-relaxed text-slate-600">{i.description}</p>}
                        <div className="mt-auto flex min-h-10 items-center justify-between gap-3 pt-3">
                          <span className="tabular-nums text-slate-900">{formatMoney(i.priceCents, currency)}</span>
                          {closedPanel ? (
                            hasOptions && (
                              <button
                                type="button"
                                onClick={() => setChoosing(choosing === i.id ? null : i.id)}
                                aria-expanded={choosing === i.id}
                                aria-label={`${choosing === i.id ? "Hide" : "See"} choices for ${i.name}`}
                                className="py-2 text-sm font-medium text-brand-700 underline decoration-brand-300 underline-offset-4 hover:decoration-brand-700"
                              >
                                {choosing === i.id ? "Hide choices" : "See choices"}
                              </button>
                            )
                          ) : q > 0 && !hasOptions ? (
                            <div className="flex h-10 items-center rounded-full bg-brand-600 text-white">
                              <button type="button" onClick={() => add(i.id, -1)} className="grid h-10 w-10 place-items-center rounded-full hover:bg-brand-700" aria-label={`Remove one ${i.name}`}>
                                <Icon name="minus" className="h-4 w-4" />
                              </button>
                              <span className="min-w-5 text-center text-sm font-semibold tabular-nums">{q}</span>
                              <button type="button" onClick={() => add(i.id, 1)} className="grid h-10 w-10 place-items-center rounded-full hover:bg-brand-700" aria-label={`Add ${i.name}`}>
                                <Icon name="plus" className="h-4 w-4" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => (hasOptions ? setChoosing(choosing === i.id ? null : i.id) : add(i.id, 1))}
                              aria-expanded={hasOptions ? choosing === i.id : undefined}
                              className={`flex h-10 items-center gap-1.5 rounded-full px-4 text-sm font-medium ring-1 ring-inset ${
                                q ? "bg-brand-600 text-white ring-brand-600 hover:bg-brand-700" : "text-brand-700 ring-brand-300 hover:bg-brand-50 hover:ring-brand-600"
                              }`}
                              aria-label={`Add ${i.name}${q ? `, ${q} in your order` : ""}`}
                            >
                              <Icon name="plus" className="h-4 w-4" /> {q ? `${q} added` : "Add"}
                            </button>
                          )}
                        </div>
                      </div>
                      {i.photo && (
                        <button
                          type="button"
                          onClick={() => setViewing(i)}
                          className="h-28 w-28 shrink-0 overflow-hidden rounded-lg bg-slate-100"
                          aria-label={`See photo of ${i.name}`}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={i.photo.small} alt="" width={112} height={112} loading="lazy" decoding="async" className="h-full w-full object-cover" />
                        </button>
                      )}
                      {choosing === i.id && closedPanel && <ChoiceList item={i} currency={currency} />}
                      {choosing === i.id && !closedPanel && (
                        <Chooser
                          item={i}
                          currency={currency}
                          onAdd={(choices) => {
                            add(i.id, 1, choices);
                            setChoosing(null);
                          }}
                        />
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      </div>

      <aside ref={cartRef} id="cart" className="h-fit scroll-mt-4 rounded-2xl bg-white p-5 ring-1 ring-slate-200 md:p-6 lg:sticky lg:top-4">
        {closedPanel || (
          <h2 className="font-display text-2xl">
            Your order
          </h2>
        )}
        {closedPanel ? null : lines.length === 0 ? (
          <div className="mt-4 border-t border-slate-200 pt-4 text-sm text-slate-600">
            Add something from the menu to get started.
          </div>
        ) : (
          <form action={action} className="mt-4 space-y-4">
            <ul className="space-y-2 text-sm">
              {lines.map((l) => (
                <li key={l.key} className="flex items-start justify-between gap-2">
                  <span>
                    <span className="font-semibold text-brand-700">{l.quantity}×</span> {l.item.name}
                    {l.label && <span className="block text-xs text-slate-500">{l.label}</span>}
                  </span>
                  <span className="flex items-center gap-2 tabular-nums">
                    {formatMoney(l.unitPriceCents * l.quantity, currency)}
                    {l.item.options.length > 0 && (
                      <button
                        type="button"
                        onClick={() => add(l.item.id, -1, l.choices)}
                        className="grid h-6 w-6 place-items-center rounded-full text-slate-600 ring-1 ring-slate-300 hover:bg-slate-50"
                        aria-label={`Remove one ${l.item.name} ${l.label ?? ""}`}
                      >
                        <Icon name="minus" className="h-3 w-3" />
                      </button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
            {delivery && (
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 text-sm font-semibold">
                {[false, true].map((d) => (
                  <button
                    key={String(d)}
                    type="button"
                    aria-pressed={byDriver === d}
                    onClick={() => setByDriver(d)}
                    className={`rounded-lg py-2 ${byDriver === d ? "bg-white text-brand-700 shadow-sm" : "text-slate-600"}`}
                  >
                    {d ? "Delivery" : "Pickup"}
                  </button>
                ))}
              </div>
            )}
            {delivering && (
              <div className="space-y-2">
                {delivery.test && (
                  <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-200">
                    Only your team sees delivery: it uses test keys, so no real driver comes. The card payment is real.
                  </p>
                )}
                <input aria-label="Street address" required placeholder="Street address" autoComplete="address-line1" value={address.street} onChange={(e) => editAddress("street", e.target.value)} className={inputCls} />
                <div className="grid grid-cols-2 gap-2">
                  <input aria-label="Unit" placeholder="Unit (optional)" autoComplete="address-line2" value={address.unit} onChange={(e) => editAddress("unit", e.target.value)} className={inputCls} />
                  <input aria-label="City" required placeholder="City" autoComplete="address-level2" value={address.city} onChange={(e) => editAddress("city", e.target.value)} className={inputCls} />
                  <input aria-label={delivery.country === "CA" ? "Province" : "State"} required maxLength={2} placeholder={delivery.country === "CA" ? "Province (BC)" : "State (WA)"} autoComplete="address-level1" value={address.region} onChange={(e) => editAddress("region", e.target.value)} className={inputCls} />
                  <input aria-label={delivery.country === "CA" ? "Postal code" : "ZIP code"} required placeholder={delivery.country === "CA" ? "Postal code" : "ZIP code"} autoComplete="postal-code" value={address.postalCode} onChange={(e) => editAddress("postalCode", e.target.value)} className={inputCls} />
                </div>
                <input aria-label="Instructions for the driver" maxLength={250} placeholder="Buzzer or instructions for the driver" value={instructions} onChange={(e) => setInstructions(e.target.value)} className={inputCls} />
                {quote ? (
                  <p className="rounded-xl bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800 ring-1 ring-emerald-200">
                    {quote.feeCents ? `Delivery is ${formatMoney(quote.feeCents, currency)}` : "Free delivery"}
                    {quote.etaMinutes != null && `, about ${quote.etaMinutes} minutes`}
                  </p>
                ) : (
                  <button
                    type="button"
                    onClick={checkPrice}
                    disabled={quoting || !address.street || !address.city || !address.region || !address.postalCode}
                    className="w-full rounded-xl py-2.5 text-sm font-semibold text-brand-700 ring-1 ring-brand-300 hover:bg-brand-50 disabled:opacity-50"
                  >
                    {quoting ? "Checking…" : "Check delivery price"}
                  </button>
                )}
                {quoteError && !quote && <p className="text-sm text-red-700">{quoteError}</p>}
                <label className="block text-sm text-slate-700">
                  Driver tip (all of it goes to the driver)
                  <select value={tipPct} onChange={(e) => setTipPct(Number(e.target.value))} className={`${inputCls} mt-1`}>
                    {TIPS.map((p) => (
                      <option key={p} value={p}>
                        {p ? `${p}% (${formatMoney(Math.round((food * p) / 100), currency)})` : "No tip"}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
            <div className="space-y-1 border-t border-slate-100 pt-3 text-sm">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span className="tabular-nums">{formatMoney(totals.subtotalCents, currency)}</span>
              </div>
              {delivering && (
                <div className="flex justify-between text-slate-600">
                  <span>Delivery</span>
                  <span className="tabular-nums">{quote ? formatMoney(quote.feeCents, currency) : "Check price"}</span>
                </div>
              )}
              {totals.tipCents > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>Driver tip</span>
                  <span className="tabular-nums">{formatMoney(totals.tipCents, currency)}</span>
                </div>
              )}
              {totals.taxCents > 0 && (
                <div className="flex justify-between text-slate-500">
                  <span>Tax</span>
                  <span className="tabular-nums">{formatMoney(totals.taxCents, currency)}</span>
                </div>
              )}
              <div className="flex justify-between pt-1 text-base font-bold">
                <span>Total</span>
                <span className="tabular-nums">{formatMoney(totals.totalCents, currency)}</span>
              </div>
            </div>
            <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800 ring-1 ring-emerald-200">
              <Icon name="gift" className="h-4 w-4" /> You&apos;ll earn {totals.pointsEarned} points
            </div>

            <input type="hidden" name="orgSlug" value={orgSlug} />
            <input type="hidden" name="locationSlug" value={locationSlug} />
            <input
              type="hidden"
              name="items"
              value={JSON.stringify(lines.map((l) => ({ menuItemId: l.item.id, quantity: l.quantity, choices: l.choices })))}
            />
            <input
              type="hidden"
              name="delivery"
              value={delivering ? JSON.stringify({ address, instructions, shownFeeCents: quote?.feeCents ?? 0, orderValueCents: food, tipCents }) : ""}
            />
            <input name="name" required placeholder={delivering ? "Your name" : "Name for pickup"} aria-label="Name" value={who.name} onChange={(e) => setWho({ ...who, name: e.target.value })} className={inputCls} />
            <input name="phone" type="tel" required={delivering} placeholder={delivering ? "Phone (for the driver)" : "Phone"} aria-label="Phone" value={who.phone} onChange={(e) => setWho({ ...who, phone: e.target.value })} className={inputCls} />
            <input name="email" type="email" placeholder="Email" aria-label="Email" value={who.email} onChange={(e) => setWho({ ...who, email: e.target.value })} className={inputCls} />
            <label className="block text-xs text-slate-500">
              Birthday (optional, for a birthday treat)
              <input name="birthday" type="date" className={`${inputCls} mt-1`} />
            </label>
            <textarea name="notes" placeholder="Notes for the kitchen" rows={2} className={inputCls} />
            <label className="block text-sm text-slate-700">
              Use a reward (if you have enough points)
              <select name="reward" defaultValue="" className={`${inputCls} mt-1`}>
                <option value="">Save my points</option>
                {rewards.map((r) => (
                  <option key={r.id ?? "standard"} value={r.id ?? "standard"}>
                    {r.label} ({r.cost.toLocaleString("en-US")} points)
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-start gap-2.5 text-sm text-slate-700">
              <input type="checkbox" name="optIn" className="mt-0.5 h-4 w-4 accent-brand-600" />
              <span>Send me offers and birthday rewards. You can opt out any time.</span>
            </label>
            {payOnline && payAtPickup && !delivering ? (
              <fieldset className="grid grid-cols-2 gap-2 text-sm">
                <legend className="col-span-2 mb-2 font-medium">Payment</legend>
                <label className="flex cursor-pointer items-center gap-2 rounded-xl p-3 ring-1 ring-slate-200 has-checked:bg-brand-50 has-checked:ring-brand-400">
                  <input type="radio" name="paymentMethod" value="card" defaultChecked className="accent-brand-600" /> Pay now
                </label>
                <label className="flex cursor-pointer items-center gap-2 rounded-xl p-3 ring-1 ring-slate-200 has-checked:bg-brand-50 has-checked:ring-brand-400">
                  <input type="radio" name="paymentMethod" value="pay_at_pickup" className="accent-brand-600" /> At pickup
                </label>
              </fieldset>
            ) : (
              <input type="hidden" name="paymentMethod" value={payOnline ? "card" : "pay_at_pickup"} />
            )}
            {state.error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700 ring-1 ring-red-200">{state.error}</p>}
            {tooSmall && <p className="text-sm text-amber-800">Delivery orders start at {formatMoney(delivery.minOrderCents, currency)}.</p>}
            <button
              disabled={pending || (delivering && (!quote || tooSmall))}
              className="flex w-full items-center justify-between rounded-xl bg-brand-600 px-5 py-3.5 font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
            >
              <span>{pending ? "Placing order…" : delivering ? "Pay and order delivery" : "Place pickup order"}</span>
              <span className="tabular-nums">{formatMoney(totals.totalCents, currency)}</span>
            </button>
            <p className="text-center text-xs text-slate-500">
              {payOnline ? "Card payments are processed securely by Stripe." : "Pay when you pick up."}
            </p>
          </form>
        )}
      </aside>

      {count > 0 && !closedPanel && !cartInView && (
        <a
          href="#cart"
          className="fixed inset-x-4 bottom-4 z-20 flex items-center justify-between rounded-full bg-brand-600 py-4 pl-4 pr-6 font-semibold text-white shadow-2xl ring-1 ring-white/25 lg:hidden"
        >
          <span className="flex items-center gap-2">
            <span className="grid h-6 min-w-6 place-items-center rounded-full bg-white px-1.5 text-xs text-brand-700">{count}</span>
            View order
          </span>
          <span className="tabular-nums">{formatMoney(totals.totalCents, currency)}</span>
        </a>
      )}
      {viewing && <PhotoView item={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}

/** The bigger photo, opened by tapping the small one. Tap anywhere to close. */
function PhotoView({ item, onClose }: { item: Item; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => ref.current?.showModal(), []);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={() => ref.current?.close()}
      aria-label={item.name}
      className="m-auto w-[calc(100%-2rem)] max-w-lg overflow-hidden rounded-3xl bg-white p-0 shadow-2xl backdrop:bg-slate-900/70"
    >
      <div className="relative">
        {/* The small photo is already on the phone, so it shows while the big one loads. */}
        <div className="bg-slate-100 bg-cover bg-center" style={{ backgroundImage: `url("${item.photo!.small}")` }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={item.photo!.large} alt={item.name} className="max-h-[70vh] min-h-48 w-full object-cover" />
        </div>
        <button type="button" autoFocus aria-label="Close" className="absolute right-3 top-3 grid h-9 w-9 place-items-center rounded-full bg-white/90 text-slate-700 shadow">
          <Icon name="x" className="h-4 w-4" />
        </button>
      </div>
      <div className="p-5">
        <div className="font-display text-2xl">{item.name}</div>
        {item.description && <p className="mt-1 text-sm text-slate-600">{item.description}</p>}
      </div>
    </dialog>
  );
}

/** The same choices with their prices, to read while the store is closed. */
function ChoiceList({ item, currency }: { item: Item; currency: string }) {
  return (
    <div className="w-full space-y-3 border-t border-slate-100 pt-3 text-sm">
      {item.options.map((g) => (
        <div key={g.name}>
          <div className="mb-1 font-medium">{g.name}</div>
          <ul className="space-y-1">
            {g.choices.map((c) => (
              <li key={c.name} className="flex justify-between gap-2">
                <span>{c.name}</span>
                {c.priceCents > 0 && <span className="tabular-nums text-slate-500">+{formatMoney(c.priceCents, currency)}</span>}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** Size, extras and so on, shown under an item before it goes in the cart. */
function Chooser({ item, currency, onAdd }: { item: Item; currency: string; onAdd: (choices: Choice[]) => void }) {
  const [picked, setPicked] = useState<Choice[]>([]);
  const has = (group: string, choice: string) => picked.some((p) => p.group === group && p.choice === choice);
  const ready = item.options.every((g) => !g.pickOne || picked.some((p) => p.group === g.name));
  const extra = item.options.flatMap((g) => g.choices.filter((c) => has(g.name, c.name))).reduce((n, c) => n + c.priceCents, 0);
  const toggle = (g: ItemOption, choice: string) =>
    setPicked((p) => {
      if (g.pickOne) return [...p.filter((x) => x.group !== g.name), { group: g.name, choice }];
      return has(g.name, choice) ? p.filter((x) => !(x.group === g.name && x.choice === choice)) : [...p, { group: g.name, choice }];
    });
  // In menu order, so the same choices always make the same cart line.
  const inOrder = item.options.flatMap((g) => g.choices.filter((c) => has(g.name, c.name)).map((c) => ({ group: g.name, choice: c.name })));
  return (
    <div className="w-full space-y-3 border-t border-slate-100 pt-3">
      {item.options.map((g) => (
        <fieldset key={g.name} className="text-sm">
          <legend className="mb-1.5 font-medium">
            {g.name} <span className="font-normal text-slate-500">{g.pickOne ? "(choose one)" : "(optional)"}</span>
          </legend>
          <div className="space-y-1.5">
            {g.choices.map((c) => (
              <label key={c.name} className="flex cursor-pointer items-center gap-2">
                <input
                  type={g.pickOne ? "radio" : "checkbox"}
                  name={`${item.id}-${g.name}`}
                  checked={has(g.name, c.name)}
                  onChange={() => toggle(g, c.name)}
                  className="h-4 w-4 accent-brand-600"
                />
                <span className="flex-1">{c.name}</span>
                {c.priceCents > 0 && <span className="tabular-nums text-slate-500">+{formatMoney(c.priceCents, currency)}</span>}
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      <button
        type="button"
        disabled={!ready}
        onClick={() => onAdd(inOrder)}
        className="w-full rounded-xl bg-brand-600 py-2.5 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
      >
        Add {formatMoney(item.priceCents + extra, currency)}
      </button>
    </div>
  );
}
