import { count } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireAdmin } from "@/lib/admin-auth";
import { reviewsForAdmin } from "@/server/reviews";
import { AdminNav } from "../nav";
import { ActionForm } from "../ui";
import { importReviewsAction, moderateReviewAction } from "../actions";

export const metadata = { title: "Reviews", robots: { index: false } };

type Review = typeof schema.reviews.$inferSelect;

function ReviewRow({ r }: { r: Review }) {
  const button = (op: string, label: string, cls: string) => (
    <form action={moderateReviewAction}>
      <input type="hidden" name="id" value={r.id} />
      <input type="hidden" name="op" value={op} />
      <button className={`rounded-full px-3 py-1 text-xs font-semibold ${cls}`}>{label}</button>
    </form>
  );
  return (
    <li className="rounded-2xl border border-black/5 bg-white p-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-amber-500">{"★".repeat(r.rating)}{"☆".repeat(5 - r.rating)}</span>
        <a href={`/products/${r.productHandle}#reviews`} className="font-medium underline" target="_blank">
          {r.productHandle}
        </a>
        <span className="text-neutral-500">
          by {r.reviewerName}
          {r.orderNumber ? ` · order #${r.orderNumber}` : ""}
          {r.verified ? " · verified buyer" : r.source === "judgeme" ? " · from Judge.me" : ""}
        </span>
        <div className="ml-auto flex gap-2">
          {r.published ? button("hide", "Hide", "bg-neutral-100 hover:bg-neutral-200") : button("show", "Approve", "bg-green-600 text-white hover:bg-green-700")}
          {button("delete", "Delete", "text-red-600 hover:bg-red-50")}
        </div>
      </div>
      {r.title && <div className="mt-2 font-semibold">{r.title}</div>}
      <p className="mt-1 whitespace-pre-line text-sm text-neutral-700">{r.body}</p>
    </li>
  );
}

export default async function AdminReviews() {
  await requireAdmin();
  const [{ n }] = await db.select({ n: count() }).from(schema.reviews);
  const { pending, recent } = await reviewsForAdmin();
  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      <AdminNav active="/admin/reviews" />
      <h1 className="text-2xl font-black">Reviews</h1>
      <p className="mt-1 text-sm text-neutral-600">
        {n} reviews in total. Customers can review items from their order page once the order has shipped (the shipping email links to it).
        New reviews wait here until you approve them.
      </p>

      <section className="mt-6">
        <h2 className="font-semibold">Waiting for approval ({pending.length})</h2>
        {pending.length ? (
          <ul className="mt-3 space-y-3">
            {pending.map((r) => (
              <ReviewRow key={r.id} r={r} />
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-neutral-500">Nothing to check right now.</p>
        )}
      </section>

      <section className="mt-6 rounded-2xl bg-neutral-50 p-5">
        <h2 className="font-semibold">Import from Judge.me</h2>
        <p className="mt-1 text-sm text-neutral-600">
          In Shopify, open Judge.me → Settings → Import/Export → Export reviews. Upload the CSV file here. Uploading the same file twice won&apos;t create duplicates.
        </p>
        <ActionForm action={importReviewsAction} submit="Import reviews" className="mt-4 space-y-3">
          <input type="file" name="file" accept=".csv,text/csv" required className="block text-sm" />
        </ActionForm>
      </section>

      <section className="mt-8">
        <h2 className="font-semibold">On the store (newest {recent.length})</h2>
        <ul className="mt-3 space-y-3">
          {recent.map((r) => (
            <ReviewRow key={r.id} r={r} />
          ))}
        </ul>
      </section>
    </div>
  );
}
