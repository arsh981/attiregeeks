import Link from "next/link";
import { findPhrase, PHRASES } from "@/lib/design/phrases";
import { CATEGORIES, category } from "@/lib/design/categories";
import { requireAdmin } from "@/lib/admin-auth";
import { db, schema } from "@/db";
import { botSettings, designBotEnabled, draftsForAdmin, PER_DAY_CHOICES, perDay, productTitle, WAITING } from "@/server/design-bot";
import { storeCurrency } from "@/server/config";
import { formatMoney } from "@/lib/money";
import { ActionForm } from "../ui";
import { setPausedAction, approveAllAction, checkDesignsAction, checkStyleSamplesAction, redoPhotosAction, setMockupViewAction, startStyleSamplesAction, decideDesignAction, makeDesignsNowAction, remakeWaitingAction, retryFailedAction, setDesignPriceAction, setDesignPricesAction, setPerDayAction } from "./actions";

export const metadata = { title: "Designs", robots: { index: false } };

const BADGE: Record<string, string> = {
  draft: "bg-amber-100 text-amber-800",
  ready: "bg-amber-100 text-amber-800",
  emailed: "bg-amber-100 text-amber-800",
  approved: "bg-green-100 text-green-800",
  skipped: "bg-neutral-100 text-neutral-600",
  failed: "bg-red-100 text-red-700",
};
const LABEL: Record<string, string> = { draft: "Making mockups", ready: "Waiting for you", emailed: "Waiting for you", approved: "Live", skipped: "Skipped", failed: "Failed" };

export default async function AdminDesigns({ searchParams }: PageProps<"/admin/designs">) {
  await requireAdmin();
  const q = await searchParams;
  const cat = typeof q.category === "string" && category(q.category) ? q.category : undefined;
  const show = q.show === "decided" ? "decided" : q.show === "all" ? undefined : "waiting";
  const [quota, all, usedRows, settings] = await Promise.all([perDay(), draftsForAdmin(), db.select({ id: schema.designDrafts.phraseId }).from(schema.designDrafts), botSettings()]);
  const currency = storeCurrency();
  const dollars = (cents?: number | null) => (cents ? (cents / 100).toFixed(2) : "");
  const used = new Set(usedRows.map((r) => r.id));
  const total = Object.values(PHRASES).flat().length;
  const items = all.filter((d) => (!cat || d.category === cat) && (!show || (show === "waiting") === WAITING.includes(d.status)));
  const waitingCount = all.filter((d) => WAITING.includes(d.status) && (!cat || d.category === cat)).length;
  const allWaiting = all.filter((d) => WAITING.includes(d.status)).length;
  const waitingHoodies = all.filter((d) => WAITING.includes(d.status) && d.garment === "hoodie").length;
  const failedRows = all.filter((d) => d.status === "failed");
  const link = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const next = { category: cat, show: q.show as string | undefined, ...patch };
    for (const [k, v] of Object.entries(next)) if (v) p.set(k, v);
    return `/admin/designs${p.size ? `?${p}` : ""}`;
  };
  const pill = (active: boolean) => `rounded-full px-3 py-1.5 text-sm font-medium ${active ? "bg-ink text-white" : "bg-white text-neutral-700 hover:bg-neutral-100"}`;

  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight">Designs</h1>
      <p className="mt-1 max-w-3xl text-sm text-neutral-600">
        {`Every day from 10 AM Vancouver time (17:00 UTC) the design bot makes ${quota} new designs from the library as hidden drafts, spread evenly over the categories, and emails you once they're ready. ${used.size} of ${total} library phrases used so far.`}{" "}
        Approve puts a design live; Skip deletes it from Printful and the shop.
        {designBotEnabled() ? "" : " The bot is currently off (DESIGN_BOT=0 or Printful not connected)."}
      </p>

      {settings.removeBots && (
        <div className="mt-4 rounded-xl bg-white p-4 text-sm ring-1 ring-black/5">
          <p className="font-semibold">
            {settings.removeBots.done
              ? "All bot products were deleted from the shop and Printful."
              : "Deleting all bot products from the shop and Printful, about 40 every 20 minutes…"}
          </p>
          {!!settings.removeBots.kept?.length && (
            <>
              <p className="mt-2 text-black/60">Kept because an open order still needs them (delete them in Products once the order ships):</p>
              <ul className="mt-1 list-disc pl-5 text-black/60">
                {settings.removeBots.kept.map((k) => (
                  <li key={k}>{k}</li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
      <form action={setPausedAction} className={`mt-4 flex flex-wrap items-center gap-3 rounded-xl p-4 text-sm ${settings.paused ? "bg-amber-50 text-amber-900" : "bg-white ring-1 ring-black/5"}`}>
        <input type="hidden" name="paused" value={settings.paused ? "0" : "1"} />
        <p className="font-semibold">{settings.paused ? "The bot is paused: no new designs are made. Photos of the existing designs still get finished." : "The bot is making new designs every day."}</p>
        <button className="rounded-full bg-ink px-4 py-2 font-semibold text-white hover:bg-black/80">{settings.paused ? "Resume the bot" : "Pause the bot"}</button>
      </form>

      <div className="mt-4 flex flex-wrap items-start gap-3">
        <ActionForm action={approveAllAction} submit={`Approve all ${waitingCount} waiting${cat ? ` ${category(cat)!.label}` : ""}`} pendingText="Approving…" className="space-y-2">
          <input type="hidden" name="category" value={cat ?? ""} />
        </ActionForm>
        <ActionForm action={makeDesignsNowAction} submit="Make the next batch now" pendingText="Designing… (about a minute)" className="space-y-2" />
        <ActionForm action={checkDesignsAction} submit="Check mockups now" className="space-y-2" />
        {allWaiting > 0 && <ActionForm action={remakeWaitingAction} submit={`Remake all ${allWaiting} waiting`} pendingText="Remaking… (about a minute)" className="space-y-2" />}
        {waitingHoodies > 0 && (
          <ActionForm action={remakeWaitingAction} submit={`Remake ${waitingHoodies} waiting hoodies`} pendingText="Remaking… (about a minute)" className="space-y-2">
            <input type="hidden" name="garment" value="hoodie" />
          </ActionForm>
        )}
        {failedRows.length > 0 && <ActionForm action={retryFailedAction} submit={`Retry ${failedRows.length} failed`} pendingText="Retrying… (about a minute)" className="space-y-2" />}
        <form action={setPerDayAction} className="flex items-center gap-2 text-sm">
          <label htmlFor="perDay" className="text-neutral-600">Designs a day</label>
          <select id="perDay" name="perDay" defaultValue={quota} className="rounded-full border border-black/10 bg-white px-3 py-2">
            {PER_DAY_CHOICES.map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
          <button className="rounded-full bg-white px-4 py-2 font-semibold text-neutral-700 ring-1 ring-black/10 hover:bg-neutral-100">Save</button>
        </form>
      </div>

      {failedRows.length > 0 && (
        <div className="mt-4 rounded-xl bg-red-50 p-4 text-sm text-red-800">
          <p className="font-semibold">{`${failedRows.length} designs couldn't be made, so they aren't waiting for approval.`}</p>
          <p className="mt-1">{`Latest error: ${failedRows[0].error ?? "unknown"}`}</p>
        </div>
      )}

      <ActionForm action={setDesignPricesAction} submit="Save prices" className="mt-4 flex flex-wrap items-end gap-3 rounded-xl bg-white p-4 text-sm ring-1 ring-black/5">
        <p className="w-full font-semibold">{`Selling price for new designs (${currency.toUpperCase()}, smallest sizes; 2XL and up add a little). Also applies to the designs waiting now.`}</p>
        <label className="flex items-center gap-2">
          T-shirts
          <input name="teePrice" inputMode="decimal" defaultValue={dollars(settings.teePrice)} placeholder="34.99" className="w-24 rounded-lg border border-black/10 px-2 py-1.5" />
        </label>
        <label className="flex items-center gap-2">
          Hoodies
          <input name="hoodiePrice" inputMode="decimal" defaultValue={dollars(settings.hoodiePrice)} placeholder="69.99" className="w-24 rounded-lg border border-black/10 px-2 py-1.5" />
        </label>
      </ActionForm>

      <section className="mt-4 rounded-xl bg-white p-4 text-sm ring-1 ring-black/5">
        <p className="font-semibold">Photo style</p>
        <p className="mt-1 text-neutral-600">
          Printful can photograph the designs in different styles (models, flat lay, folded, back view, inside label…). Make samples of one tee and one hoodie, pick a main photo
          and any extra views for the gallery, then Redo photos to update the designs you already have.
        </p>
        <div className="mt-3 flex flex-wrap gap-3">
          <ActionForm action={startStyleSamplesAction} submit="Make style samples" pendingText="Asking Printful…" className="space-y-2" />
          <ActionForm action={checkStyleSamplesAction} submit="Check samples" className="space-y-2" />
        </div>
        {(["tee", "hoodie"] as const).map((g) => {
          const s = settings.styleSamples?.[g];
          const views = settings.mockupViews?.[g] ?? [];
          const name = (v: { group: string; option?: string }) => `${v.group}${v.option ? ` · ${v.option}` : ""}`;
          const at = (img: { group: string; option: string }) => views.findIndex((v) => v.group === img.group && (v.option ?? "") === img.option);
          const choice = (img: { group: string; option: string }, op: string, label: string) => (
            <ActionForm action={setMockupViewAction} submit={label} className="space-y-1" pendingText="Saving…">
              <input type="hidden" name="garment" value={g} />
              <input type="hidden" name="op" value={op} />
              <input type="hidden" name="group" value={img.group} />
              <input type="hidden" name="option" value={img.option} />
            </ActionForm>
          );
          return (
            <div key={g} className="mt-4">
              <div className="flex flex-wrap items-center gap-3">
                <p className="font-semibold">
                  {`${g === "tee" ? "T-shirts" : "Hoodies"}: ${views.length ? `main photo ${name(views[0])}${views.length > 1 ? `, plus ${views.slice(1).map(name).join(", ")}` : ""}` : "Printful default photo"}`}
                </p>
                <ActionForm action={redoPhotosAction} submit={`Redo all ${g === "tee" ? "tee" : "hoodie"} photos`} pendingText="Queuing…" className="flex items-center gap-2">
                  <input type="hidden" name="garment" value={g} />
                </ActionForm>
                {views.length > 0 && choice({ group: "", option: "" }, "reset", "Back to Printful default")}
              </div>
              {s?.error && <p className="mt-1 text-red-700">{s.error}</p>}
              {s?.task && !s.images && !s.error && <p className="mt-1 text-neutral-500">Samples are being made…</p>}
              {s?.images && (
                <ul className="mt-2 grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-6">
                  {s.images.map((img) => {
                    const i = at(img);
                    return (
                      <li key={img.url} className={`overflow-hidden rounded-lg ${i === 0 ? "ring-2 ring-green-600" : i > 0 ? "ring-2 ring-sky-500" : "ring-1 ring-black/10"}`}>
                        {/* eslint-disable-next-line @next/next/no-img-element -- R2 sample photos */}
                        <img src={img.url} alt={img.option} loading="lazy" className="aspect-square w-full bg-neutral-100 object-cover" />
                        <div className="space-y-1 p-2 text-xs">
                          <p className="font-semibold leading-tight">{img.group}</p>
                          <p className="leading-tight text-neutral-500">{i === 0 ? `${img.option} (main photo)` : i > 0 ? `${img.option} (in gallery)` : img.option}</p>
                          {i !== 0 && choice(img, "main", "Main photo")}
                          {i < 0 && views.length > 0 && choice(img, "add", "Add to gallery")}
                          {i > 0 && choice(img, "remove", "Remove")}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </section>

      <p className="mt-4 text-sm text-neutral-600">Phrases left: {CATEGORIES.map((c) => `${c.label} ${PHRASES[c.id].filter((p) => !used.has(p.id)).length}`).join(" · ")}</p>

      <div className="mt-4 flex flex-wrap gap-2">
        <Link href={link({ category: undefined })} className={pill(!cat)}>All categories</Link>
        {CATEGORIES.map((c) => (
          <Link key={c.id} href={link({ category: c.id })} className={pill(cat === c.id)}>{c.label}</Link>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <Link href={link({ show: undefined })} className={pill(show === "waiting")}>Waiting ({waitingCount})</Link>
        <Link href={link({ show: "decided" })} className={pill(show === "decided")}>Approved and skipped</Link>
        <Link href={link({ show: "all" })} className={pill(!show)}>Everything</Link>
      </div>

      <ul className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
        {items.map((d) => {
          const p = findPhrase(d.phraseId);
          const title = p ? productTitle(p, d.garment) : d.phraseId;
          const open = WAITING.includes(d.status) && !!d.productId;
          return (
            <li key={d.id} className="overflow-hidden rounded-2xl border border-black/5 bg-white">
              {d.image && (
                // eslint-disable-next-line @next/next/no-img-element -- R2 / Printful images, already sized
                <img src={d.image} alt={title} loading="lazy" className="aspect-square w-full bg-neutral-100 object-contain" />
              )}
              <div className="space-y-1 p-3 text-sm">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold uppercase text-neutral-500">{category(d.category)?.label ?? d.category}</span>
                  <span className={`ml-auto rounded-full px-2 py-0.5 text-xs font-semibold ${BADGE[d.status]}`}>{LABEL[d.status]}</span>
                </div>
                <p className="font-semibold leading-snug">{title}</p>
                {p && <p className="text-xs text-neutral-600">{p.m}</p>}
                {d.error && <p className="text-xs text-red-700">{d.error}</p>}
                <div className="rounded-lg bg-neutral-50 p-2 text-xs">
                  <p className="text-neutral-600">
                    {d.cost
                      ? `Printful cost ${formatMoney(Math.round(d.cost.item * 100), d.cost.currency)} + ${formatMoney(Math.round(d.cost.shipping * 100), d.cost.currency)} shipping`
                      : "Printful cost: checking (within 20 minutes)"}
                  </p>
                  {d.productId && d.priceCents != null && (
                    <form action={setDesignPriceAction} className="mt-1 flex items-center gap-2">
                      <input type="hidden" name="id" value={d.id} />
                      <label className="font-semibold text-neutral-800" htmlFor={`price-${d.id}`}>Price</label>
                      <input id={`price-${d.id}`} name="price" inputMode="decimal" defaultValue={dollars(d.priceCents)} className="w-20 rounded-md border border-black/10 bg-white px-2 py-1" />
                      <span className="text-neutral-500">{currency.toUpperCase()}</span>
                      <button className="ml-auto rounded-full bg-white px-3 py-1 font-semibold ring-1 ring-black/10 hover:bg-neutral-100">Save</button>
                    </form>
                  )}
                  {d.cost && d.priceCents != null && d.cost.currency.toLowerCase() === currency && (
                    <p className="mt-1 text-neutral-500">{`Profit about ${formatMoney(d.priceCents - Math.round(d.cost.item * 100), currency)} before shipping and Stripe fees`}</p>
                  )}
                </div>
                {open && (
                  <div className="flex gap-2 pt-1">
                    {(["approve", "skip"] as const).map((op) => (
                      <form key={op} action={decideDesignAction}>
                        <input type="hidden" name="id" value={d.id} />
                        <input type="hidden" name="op" value={op} />
                        <button className={`rounded-full px-4 py-1.5 text-xs font-semibold ${op === "approve" ? "bg-green-600 text-white hover:bg-green-700" : "bg-neutral-100 hover:bg-neutral-200"}`}>
                          {op === "approve" ? "Approve" : "Skip"}
                        </button>
                      </form>
                    ))}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {!items.length && <p className="mt-6 text-sm text-neutral-500">Nothing here yet. New drafts appear within 20 minutes, or press the button above to make some now.</p>}
    </>
  );
}
