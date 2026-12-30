import Link from "next/link";
import { requireAdmin } from "@/lib/admin-auth";
import { formatMoney } from "@/lib/money";
import { storeCurrency } from "@/server/config";
import { productsForAdmin } from "@/server/admin-lists";
import { ActionForm } from "../ui";
import { inputClass } from "../input-class";
import { Badge, Card, EmptyState, PageHeader, Tabs, Thumb, tableClass, theadClass } from "../_ui/kit";
import { Icon } from "../_ui/icons";
import { DeleteProducts } from "./delete-products";
import { bulkProductsAction, copyToPrintfulAction, importCatalogAction, syncPrintfulAction, updateProductAction } from "../actions";

export const metadata = { title: "Products", robots: { index: false } };

const SHOW = { all: "All", shown: "Shown", hidden: "Hidden" } as const;

export default async function AdminProducts({ searchParams }: PageProps<"/admin/products">) {
  await requireAdmin();
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const show = typeof sp.show === "string" && sp.show in SHOW ? (sp.show as keyof typeof SHOW) : "all";
  const [products, everything] = await Promise.all([productsForAdmin({ q, show }), productsForAdmin({})]);
  const shownCount = everything.filter((p) => p.visible).length;
  const currency = storeCurrency();
  const price = (p: (typeof products)[number]) =>
    p.minCents === null ? "—" : p.minCents === p.maxCents ? formatMoney(p.minCents, currency) : `${formatMoney(p.minCents, currency)} – ${formatMoney(p.maxCents!, currency)}`;
  const link = (over: Record<string, string>) => `/admin/products?${new URLSearchParams({ ...(q ? { q } : {}), show, ...over })}`;

  return (
    <>
      <PageHeader title="Products" description={`${everything.length} products · ${shownCount} shown on the store · ${everything.length - shownCount} hidden`} />

      <div className="grid gap-6 md:grid-cols-2">
        <Card title="Sync from Printful" description="For new products: design them in Printful's Manual order / API store, set the retail prices in CAD, then press this. New products are added and shown; existing ones get new colours, sizes, prices and mockups.">
          <ActionForm action={syncPrintfulAction} submit="Sync from Printful" pendingText="Syncing…" />
        </Card>
        <Card title="Copy to Printful" description="Puts the shop's products into that same Printful store so you can see and edit them there. Copies 15 at a time: press again until it says all are done. Your photos, categories and show/hide choices stay as they are.">
          <ActionForm action={copyToPrintfulAction} submit="Copy to Printful" pendingText="Copying… (about a minute)" />
        </Card>
      </div>

      <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
        <Tabs active={show} items={(Object.keys(SHOW) as (keyof typeof SHOW)[]).map((k) => ({ key: k, label: SHOW[k], href: link({ show: k }) }))} />
        <form className="relative w-full sm:w-72">
          <input type="hidden" name="show" value={show} />
          <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-neutral-400" />
          <input name="q" defaultValue={q} placeholder="Search products" className={`${inputClass} pl-9`} aria-label="Search products" />
        </form>
      </div>

      <Card padded={false} className="mt-4">
        {/* Ticked rows belong to this form (via form="bulk"), so each row can keep its own Save form. */}
        <form id="bulk" action={bulkProductsAction} className="flex flex-wrap items-center gap-2 border-b border-black/[0.06] px-5 py-3 text-sm">
          <span className="text-neutral-500">With ticked products:</span>
          <button name="op" value="show" className="rounded-full border border-black/15 px-3 py-1 text-xs font-semibold hover:bg-neutral-100">
            Show on store
          </button>
          <button name="op" value="hide" className="rounded-full border border-black/15 px-3 py-1 text-xs font-semibold hover:bg-neutral-100">
            Hide
          </button>
          <DeleteProducts formId="bulk" />
          <span className="ml-auto text-xs text-neutral-500">
            {products.length} product{products.length === 1 ? "" : "s"}
          </span>
        </form>
        {products.length ? (
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <thead className={theadClass}>
                <tr>
                  <th className="w-10 px-5 py-2.5">
                    <span className="sr-only">Tick</span>
                  </th>
                  <th className="px-3">Product</th>
                  <th className="px-3">Price</th>
                  <th className="px-3">Shipped by</th>
                  <th className="px-3">Status</th>
                  <th className="px-5">Site and visibility</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.06]">
                {products.map((p) => (
                  <tr key={p.id} className="hover:bg-neutral-50">
                    <td className="px-5 py-3">
                      <input type="checkbox" name="ids" value={p.id} form="bulk" aria-label={`Tick ${p.title}`} className="size-4 rounded" />
                    </td>
                    <td className="px-3">
                      <div className="flex items-center gap-3">
                        <Thumb src={p.images[0]} size="size-12" />
                        <div className="min-w-0">
                          <a href={`/products/${p.handle}`} target="_blank" rel="noreferrer" className="block max-w-64 truncate font-medium hover:underline">
                            {p.title}
                          </a>
                          <div className="text-xs text-neutral-500">
                            {p.variantCount} option{p.variantCount === 1 ? "" : "s"}
                            {p.productType ? ` · ${p.productType}` : ""}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 tabular-nums">{price(p)}</td>
                    <td className="px-3">{p.fulfillment === "manual" ? <Badge tone="amber">Your team</Badge> : <Badge tone="violet">Printful</Badge>}</td>
                    <td className="px-3">{p.visible ? <Badge tone="green">Shown</Badge> : <Badge>Hidden</Badge>}</td>
                    <td className="px-5">
                      <div className="flex items-center gap-2">
                        <form action={updateProductAction} className="flex items-center gap-2">
                          <input type="hidden" name="id" value={p.id} />
                          <select name="brand" defaultValue={p.brand} className="rounded-lg border border-black/15 bg-white px-2 py-1 text-sm" aria-label="Site">
                            <option value="attire">AttireGeeks</option>
                            <option value="wellness">WellnessGeeks</option>
                          </select>
                          <select name="visible" defaultValue={p.visible ? "1" : "0"} className="rounded-lg border border-black/15 bg-white px-2 py-1 text-sm" aria-label="Visibility">
                            <option value="1">Shown</option>
                            <option value="0">Hidden</option>
                          </select>
                          <button className="rounded-full border border-black/15 px-3 py-1 text-xs font-semibold hover:bg-neutral-100">Save</button>
                        </form>
                        <DeleteProducts product={{ id: p.id, title: p.title }} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon="products" title={q || show !== "all" ? "No products match" : "No products yet"}>
            {q || show !== "all" ? (
              <Link href="/admin/products" className="underline">
                Clear the filters
              </Link>
            ) : (
              "Press Sync from Printful above."
            )}
          </EmptyState>
        )}
      </Card>

      <details className="mt-8 rounded-2xl border border-dashed border-black/15 bg-white p-5">
        <summary className="cursor-pointer font-semibold">Old: import from Shopify and Printful</summary>
        <p className="mt-2 text-sm text-neutral-600">
          Only needed for the original move. Copies every product, price, description and photo from a Shopify store and links each size and colour to its Printful product. Safe to run again: it updates
          products in place and keeps your show/hide choices.
        </p>
        <ActionForm action={importCatalogAction} submit="Import products" pendingText="Importing… (about a minute)" encType="multipart/form-data" className="mt-4 grid gap-3 sm:grid-cols-[1fr_200px_auto] sm:items-start">
          <input name="shopifyUrl" defaultValue={process.env.SHOPIFY_STORE_URL ?? "https://attiregeeks.com"} className={inputClass} aria-label="Shopify store address" />
          <input name="printfulStoreId" defaultValue={process.env.PRINTFUL_IMPORT_STORE_ID ?? ""} placeholder="Printful store ID(s), comma separated" className={inputClass} aria-label="Printful store ID of the Shopify store" />
          <label className="text-sm text-neutral-600 sm:col-span-3">
            Shopify products file (only if the import says Shopify blocked it):
            <input name="productsFile" type="file" accept=".json,application/json,text/plain" className="mt-1 block text-sm" />
          </label>
        </ActionForm>
      </details>
    </>
  );
}
