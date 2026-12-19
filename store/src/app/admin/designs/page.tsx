import { findPhrase, PHRASES } from "@/lib/design/phrases";
import { CATEGORIES, category } from "@/lib/design/categories";
import { requireAdmin } from "@/lib/admin-auth";
import { db, schema } from "@/db";
import { designBotEnabled, garmentFor, previewImage, productTitle, recentDrafts } from "@/server/design-bot";
import { ActionForm } from "../ui";
import { checkDesignsAction, decideDesignAction, makeDesignsNowAction } from "./actions";

export const metadata = { title: "Designs", robots: { index: false } };

const BADGE: Record<string, string> = {
  draft: "bg-amber-100 text-amber-800",
  ready: "bg-amber-100 text-amber-800",
  emailed: "bg-blue-100 text-blue-800",
  approved: "bg-green-100 text-green-800",
  skipped: "bg-neutral-100 text-neutral-600",
  failed: "bg-red-100 text-red-700",
};
const LABEL: Record<string, string> = { draft: "Making mockups", ready: "Waiting for you", emailed: "Waiting for you", approved: "Live", skipped: "Skipped", failed: "Failed" };

export default async function AdminDesigns() {
  await requireAdmin();
  const drafts = await recentDrafts(30);
  const used = new Set((await db.select({ id: schema.designDrafts.phraseId }).from(schema.designDrafts)).map((r) => r.id));
  const items = await Promise.all(drafts.map(async (d) => ({ d, p: findPhrase(d.phraseId), img: await previewImage(d) })));
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight">Designs</h1>
      <p className="mt-1 max-w-2xl text-sm text-neutral-600">
        Every day after 9 AM Vancouver time the design bot makes one new design per category ({CATEGORIES.map((c) => c.label).join(", ")}) as a hidden
        product, today on a {garmentFor(today) === "tee" ? "T-shirt" : "hoodie"}, and emails you the mockups. Approve puts a design live; Skip deletes it from Printful and the shop.
        {designBotEnabled() ? "" : " The bot is currently off (DESIGN_BOT=0 or Printful not connected)."}
      </p>
      <div className="mt-4 flex flex-wrap gap-3">
        <ActionForm action={makeDesignsNowAction} submit="Make today's designs now" pendingText="Designing… (about a minute)" className="space-y-2" />
        <ActionForm action={checkDesignsAction} submit="Check mockups now" className="space-y-2" />
      </div>
      <p className="mt-4 text-sm text-neutral-600">
        Phrases left:{" "}
        {CATEGORIES.map((c) => `${c.label} ${PHRASES[c.id].filter((p) => !used.has(p.id)).length}`).join(" · ")}
      </p>
      <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {items.map(({ d, p, img }) => {
          const title = p ? productTitle(p, d.garment) : d.phraseId;
          const open = d.status === "ready" || d.status === "emailed" || d.status === "draft";
          return (
            <li key={d.id} className="overflow-hidden rounded-2xl border border-black/5 bg-white">
              {img && (
                // eslint-disable-next-line @next/next/no-img-element -- R2 / Printful images, already sized
                <img src={img} alt={title} className="aspect-square w-full bg-neutral-100 object-contain" />
              )}
              <div className="space-y-1 p-4 text-sm">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold uppercase text-neutral-500">{category(d.category)?.label ?? d.category} · {d.day}</span>
                  <span className={`ml-auto rounded-full px-2 py-0.5 text-xs font-semibold ${BADGE[d.status]}`}>{LABEL[d.status]}</span>
                </div>
                <p className="font-semibold">{title}</p>
                {p && <p className="text-neutral-600">{p.m}</p>}
                {d.error && <p className="text-red-700">{d.error}</p>}
                {open && d.productId && (
                  <div className="flex gap-2 pt-2">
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
      {!items.length && <p className="mt-6 text-sm text-neutral-500">No designs yet. The first ones arrive after 9 AM, or press Make today&apos;s designs now.</p>}
    </>
  );
}
