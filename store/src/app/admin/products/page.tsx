import { asc } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireAdmin } from "@/lib/admin-auth";
import { AdminNav } from "../nav";
import { ActionForm } from "../ui";
import { inputClass } from "../input-class";
import { copyToPrintfulAction, importCatalogAction, syncPrintfulAction, updateProductAction } from "../actions";

export const metadata = { title: "Products", robots: { index: false } };

export default async function AdminProducts() {
  await requireAdmin();
  const products = await db.select().from(schema.products).orderBy(asc(schema.products.sortOrder), asc(schema.products.title));
  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      <AdminNav active="/admin/products" />
      <section className="mb-6 rounded-2xl bg-neutral-50 p-5">
        <h2 className="font-semibold">Sync from Printful</h2>
        <p className="mt-1 text-sm text-neutral-600">
          For new products: design them in Printful&apos;s Manual order / API store (the one in PRINTFUL_STORE_ID), set the retail prices in CAD,
          then press this. New products are added and shown; existing ones get new colours, sizes, prices and mockups.
        </p>
        <ActionForm action={syncPrintfulAction} submit="Sync from Printful" pendingText="Syncing…" className="mt-4 space-y-3" />
      </section>
      <section className="mb-6 rounded-2xl bg-neutral-50 p-5">
        <h2 className="font-semibold">Copy to Printful</h2>
        <p className="mt-1 text-sm text-neutral-600">
          Puts the shop&apos;s products into that same Printful store so you can see and edit them there. Copies 15 at a time: press again
          until it says all are done. Your photos, categories and show/hide choices here stay as they are.
        </p>
        <ActionForm action={copyToPrintfulAction} submit="Copy to Printful" pendingText="Copying… (about a minute)" className="mt-4 space-y-3" />
      </section>
      <section className="rounded-2xl bg-neutral-50 p-5">
        <h2 className="font-semibold">Import from Shopify and Printful</h2>
        <p className="mt-1 text-sm text-neutral-600">
          Copies every product, price, description and photo from the Shopify store and links each size and colour to its Printful product.
          Safe to run again: it updates products in place and keeps your show/hide choices.
        </p>
        <ActionForm action={importCatalogAction} submit="Import products" pendingText="Importing… (about a minute)" encType="multipart/form-data" className="mt-4 grid gap-3 sm:grid-cols-[1fr_200px_auto] sm:items-start">
          <input name="shopifyUrl" defaultValue={process.env.SHOPIFY_STORE_URL ?? "https://attiregeeks.com"} className={inputClass} aria-label="Shopify store address" />
          <input
            name="printfulStoreId"
            defaultValue={process.env.PRINTFUL_IMPORT_STORE_ID ?? ""}
            placeholder="Printful store ID(s), comma separated"
            className={inputClass}
            aria-label="Printful store ID of the Shopify store"
          />
          <label className="text-sm text-neutral-600 sm:col-span-3">
            Shopify products file (only if the import says Shopify blocked it): open{" "}
            <code>https://attiregeeks.com/products.json?limit=250</code> in your browser, save the page, and choose the file here.
            <input name="productsFile" type="file" accept=".json,application/json,text/plain" className="mt-1 block text-sm" />
          </label>
        </ActionForm>
      </section>

      <table className="mt-8 w-full text-left text-sm">
        <thead className="text-neutral-500">
          <tr>
            <th className="py-2">Product</th>
            <th>Shipped by</th>
            <th>Site</th>
            <th>Shown</th>
            <th />
          </tr>
        </thead>
        <tbody className="divide-y divide-black/5">
          {products.map((p) => (
            <tr key={p.id}>
              <td className="py-2">
                <a href={`/products/${p.handle}`} className="underline">
                  {p.title}
                </a>
              </td>
              <td>{p.fulfillment === "manual" ? "Your team" : "Printful"}</td>
              <td colSpan={3}>
                <form action={updateProductAction} className="flex items-center gap-2">
                  <input type="hidden" name="id" value={p.id} />
                  <select name="brand" defaultValue={p.brand} className="rounded-lg border border-black/15 px-2 py-1">
                    <option value="attire">AttireGeeks</option>
                    <option value="wellness">WellnessGeeks</option>
                  </select>
                  <select name="visible" defaultValue={p.visible ? "1" : "0"} className="rounded-lg border border-black/15 px-2 py-1">
                    <option value="1">Shown</option>
                    <option value="0">Hidden</option>
                  </select>
                  <button className="rounded-full border border-black/15 px-3 py-1 text-xs hover:bg-neutral-100">Save</button>
                </form>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!products.length && <p className="py-10 text-center text-neutral-500">No products yet. Run the import above.</p>}
    </div>
  );
}
