import { asc } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireAdmin } from "@/lib/admin-auth";
import { AdminNav } from "../nav";
import { ActionForm } from "../ui";
import { inputClass } from "../input-class";
import { deletePageAction, savePageAction } from "../actions";

export const metadata = { title: "Pages", robots: { index: false } };

const SUGGESTED = [
  ["about-us", "About Us"],
  ["faq", "FAQ"],
  ["contact", "Contact"],
  ["shipping-policy", "Shipping policy"],
  ["refund-policy", "Refund policy"],
  ["privacy-policy", "Privacy policy"],
  ["terms-of-service", "Terms of service"],
];

export default async function AdminPages() {
  await requireAdmin();
  const pages = await db.select().from(schema.pages).orderBy(asc(schema.pages.title));
  const missing = SUGGESTED.filter(([slug]) => !pages.some((p) => p.slug === slug));
  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      <AdminNav active="/admin/pages" />
      <h1 className="text-2xl font-black">Pages</h1>
      <p className="mt-1 text-sm text-neutral-600">
        Paste the text from your Shopify pages and policies. Leave a blank line between paragraphs. Old Shopify links like /policies/refund-policy go to the page with the same address.
      </p>
      <div className="mt-6 space-y-6">
        {[...pages.map((p) => ({ ...p, isNew: false })), ...missing.map(([slug, title]) => ({ slug, title, body: "", inFooter: true, isNew: true }))].map((p) => (
          <details key={p.slug} className="rounded-2xl bg-neutral-50 p-5" open={false}>
            <summary className="cursor-pointer font-semibold">
              {p.title} <span className="font-normal text-neutral-500">/pages/{p.slug}</span>
              {p.isNew && <span className="ml-2 rounded bg-amber-100 px-2 text-xs">not added yet</span>}
            </summary>
            <ActionForm action={savePageAction} submit="Save page" className="mt-4 space-y-3">
              <input type="hidden" name="slug" value={p.slug} />
              <input name="title" defaultValue={p.title} className={inputClass} aria-label="Title" />
              <textarea name="body" defaultValue={p.body} rows={12} className={inputClass} aria-label="Text" />
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="inFooter" defaultChecked={p.inFooter} /> Link it in the footer
              </label>
            </ActionForm>
            {!p.isNew && (
              <form action={deletePageAction} className="mt-2">
                <input type="hidden" name="slug" value={p.slug} />
                <button className="text-xs text-red-600 underline">Delete page</button>
              </form>
            )}
          </details>
        ))}
        <details className="rounded-2xl border border-dashed border-black/15 p-5">
          <summary className="cursor-pointer font-semibold">Add another page</summary>
          <ActionForm action={savePageAction} submit="Add page" className="mt-4 space-y-3">
            <input name="slug" placeholder="Address, e.g. size-guide" className={inputClass} />
            <input name="title" placeholder="Title" className={inputClass} />
            <textarea name="body" rows={8} className={inputClass} placeholder="Text" />
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="inFooter" defaultChecked /> Link it in the footer
            </label>
          </ActionForm>
        </details>
      </div>
    </div>
  );
}
