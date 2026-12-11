import { count } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireAdmin } from "@/lib/admin-auth";
import { AdminNav } from "../nav";
import { ActionForm } from "../ui";
import { importReviewsAction } from "../actions";

export const metadata = { title: "Reviews", robots: { index: false } };

export default async function AdminReviews() {
  await requireAdmin();
  const [{ n }] = await db.select({ n: count() }).from(schema.reviews);
  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      <AdminNav active="/admin/reviews" />
      <h1 className="text-2xl font-black">Reviews</h1>
      <p className="mt-1 text-sm text-neutral-600">{n} reviews on the store.</p>
      <section className="mt-6 rounded-2xl bg-neutral-50 p-5">
        <h2 className="font-semibold">Import from Judge.me</h2>
        <p className="mt-1 text-sm text-neutral-600">
          In Shopify, open Judge.me → Settings → Import/Export → Export reviews. Upload the CSV file here. Uploading the same file twice won&apos;t create duplicates.
        </p>
        <ActionForm action={importReviewsAction} submit="Import reviews" className="mt-4 space-y-3">
          <input type="file" name="file" accept=".csv,text/csv" required className="block text-sm" />
        </ActionForm>
      </section>
    </div>
  );
}
