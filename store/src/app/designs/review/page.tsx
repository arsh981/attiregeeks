import { findPhrase } from "@/lib/design/phrases";
import { category } from "@/lib/design/categories";
import { checkReviewToken, draftsByIds, previewImage, productTitle, type ReviewAction } from "@/server/design-bot";
import { reviewDesignsAction } from "./actions";

export const metadata = { title: "Review new designs", robots: { index: false } };

const STATUS: Record<string, string> = { approved: "Live in the shop", skipped: "Skipped and deleted", failed: "Couldn't be made" };

/**
 * Where the design bot's email buttons land. The link is signed, so no sign-in is
 * needed, but nothing changes until the owner presses the button (email scanners
 * that open links can't approve or skip anything).
 */
export default async function ReviewDesigns({ searchParams }: PageProps<"/designs/review">) {
  const q = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const ids = one(q.d);
  const action = one(q.a) as ReviewAction;
  const token = one(q.t);
  const valid = (action === "approve" || action === "skip") && (await checkReviewToken(ids, action, token));
  const drafts = valid ? await draftsByIds(ids.split(".").filter(Boolean)) : [];
  const items = await Promise.all(
    drafts.map(async (d) => {
      const p = findPhrase(d.phraseId);
      return { d, title: p ? productTitle(p, d.garment) : d.phraseId, meaning: p?.m ?? "", cat: category(d.category)?.label ?? d.category, img: await previewImage(d) };
    }),
  );
  const open = items.filter((i) => i.d.status !== "approved" && i.d.status !== "skipped" && i.d.status !== "failed");
  const verb = action === "approve" ? "Approve" : "Skip";

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-10">
      <h1 className="text-2xl font-bold tracking-tight">New designs</h1>
      {!valid ? (
        <p className="mt-4 text-neutral-700">This link isn&apos;t valid. Open the drafts from your dashboard instead: <a className="underline" href="/admin/designs">Designs</a>.</p>
      ) : (
        <>
          {one(q.done) && <p className="mt-4 rounded-xl bg-green-50 p-3 text-green-800">Done. {action === "approve" ? "Approved designs are now live in the shop." : "Skipped designs were deleted from Printful and the shop."}</p>}
          <ul className="mt-6 grid gap-4 sm:grid-cols-2">
            {items.map(({ d, title, meaning, cat, img }) => (
              <li key={d.id} className="overflow-hidden rounded-2xl border border-black/10 bg-white">
                {img && (
                  // eslint-disable-next-line @next/next/no-img-element -- R2 / Printful images, already sized
                  <img src={img} alt={title} className="aspect-square w-full bg-neutral-100 object-contain" />
                )}
                <div className="p-4">
                  <p className="text-xs font-semibold uppercase text-neutral-500">{cat}</p>
                  <p className="font-semibold">{title}</p>
                  <p className="mt-1 text-sm text-neutral-600">{meaning}</p>
                  {STATUS[d.status] && <p className="mt-2 text-sm font-semibold">{STATUS[d.status]}</p>}
                </div>
              </li>
            ))}
          </ul>
          {open.length > 0 && (
            <form action={reviewDesignsAction} className="mt-6">
              <input type="hidden" name="d" value={ids} />
              <input type="hidden" name="a" value={action} />
              <input type="hidden" name="t" value={token} />
              <button className={`rounded-full px-6 py-3 font-semibold text-white ${action === "approve" ? "bg-green-600 hover:bg-green-700" : "bg-red-600 hover:bg-red-700"}`}>
                {verb} {open.length === 1 ? "this design" : `these ${open.length} designs`}
              </button>
              <p className="mt-2 text-sm text-neutral-500">{action === "approve" ? "It goes live in the shop straight away." : "It's deleted from Printful and the shop."}</p>
            </form>
          )}
        </>
      )}
    </main>
  );
}
