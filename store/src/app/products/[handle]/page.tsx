import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getProduct } from "@/server/catalog";
import { storeCurrency } from "@/server/config";
import { reviewsFor } from "@/server/reviews";
import { getSite } from "@/server/site";
import { sanitizeHtml } from "@/lib/sanitize";
import { ProductView } from "@/components/product-view";

export async function generateMetadata({ params }: PageProps<"/products/[handle]">): Promise<Metadata> {
  const { handle } = await params;
  const site = await getSite();
  const found = await getProduct(handle, site.brands);
  if (!found) return {};
  const text = found.product.descriptionHtml.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 160);
  return { title: found.product.title, description: text, openGraph: { images: found.product.images.slice(0, 1) } };
}

function Stars({ value }: { value: number }) {
  return (
    <span className="text-accent-500" aria-label={`${value.toFixed(1)} out of 5`}>
      {"★★★★★".slice(0, Math.round(value))}
      <span className="text-neutral-300">{"★★★★★".slice(Math.round(value))}</span>
    </span>
  );
}

export default async function ProductPage({ params }: PageProps<"/products/[handle]">) {
  const { handle } = await params;
  const site = await getSite();
  const found = await getProduct(handle, site.brands);
  if (!found) notFound();
  const { product, variants } = found;
  const reviews = await reviewsFor(product.handle);
  const shipsBy = product.fulfillment === "manual" ? "Packed and shipped by our own team." : "Made to order and shipped worldwide.";

  return (
    <div className="mx-auto max-w-6xl px-4 py-10">
      <ProductView
        handle={product.handle}
        title={product.title}
        images={product.images}
        optionNames={product.optionNames}
        currency={storeCurrency()}
        variants={variants.map((v) => ({
          id: v.id,
          title: v.title,
          options: v.options,
          priceCents: v.priceCents,
          compareAtCents: v.compareAtCents,
          imageUrl: v.imageUrl,
          available: v.available,
        }))}
      >
        {reviews.rows.length > 0 && (
          <a href="#reviews" className="mt-4 flex items-center gap-2 text-sm">
            <Stars value={reviews.average} /> {reviews.average.toFixed(1)} ({reviews.rows.length} reviews)
          </a>
        )}
        <p className="mt-6 text-sm text-neutral-500">{shipsBy} Prices in {storeCurrency().toUpperCase()}; you can pay in your own currency at checkout.</p>
        <div className="prose-store mt-6 text-sm leading-relaxed text-neutral-700" dangerouslySetInnerHTML={{ __html: sanitizeHtml(product.descriptionHtml) }} />
      </ProductView>

      {reviews.rows.length > 0 && (
        <section id="reviews" className="mt-16 border-t border-black/5 pt-10">
          <h2 className="text-2xl font-black">Reviews</h2>
          <ul className="mt-6 grid gap-6 md:grid-cols-2">
            {reviews.rows.slice(0, 50).map((r) => (
              <li key={r.id} className="rounded-2xl bg-neutral-50 p-5">
                <Stars value={r.rating} />
                {r.title && <div className="mt-2 font-semibold">{r.title}</div>}
                <p className="mt-1 text-sm text-neutral-700">{r.body}</p>
                <div className="mt-3 text-xs text-neutral-500">
                  {r.reviewerName}
                  {r.reviewedAt ? ` · ${r.reviewedAt.toLocaleDateString("en-CA", { year: "numeric", month: "short", day: "numeric" })}` : ""}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
