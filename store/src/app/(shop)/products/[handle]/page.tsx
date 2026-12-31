import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getProduct } from "@/server/catalog";
import { currentCustomer } from "@/lib/customer-auth";
import { recordProductView } from "@/server/reminders";
import { storeCurrency } from "@/server/config";
import { reviewsFor } from "@/server/reviews";
import { getSite } from "@/server/site";
import { sanitizeHtml } from "@/lib/sanitize";
import { slugify } from "@/lib/money";
import { deliveryEstimate } from "@/lib/delivery";
import { splitSizeGuide } from "@/lib/size-guide";
import { isColourOption } from "@/lib/storefront";
import { ProductView } from "@/components/product-view";
import { Promises } from "@/components/promises";
import { ViewContentEvent } from "@/components/view-content-event";
import type { WardrobeItem } from "@/components/wardrobe";

export async function generateMetadata({ params }: PageProps<"/products/[handle]">): Promise<Metadata> {
  const { handle } = await params;
  const site = await getSite();
  const found = await getProduct(handle, site.brands);
  if (!found) return {};
  const text = found.product.descriptionHtml.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 160);
  const images = found.product.images.slice(0, 1);
  return {
    title: found.product.title,
    description: text,
    alternates: { canonical: `/products/${handle}` },
    openGraph: { title: found.product.title, description: text, images, url: `/products/${handle}` },
    twitter: { card: "summary_large_image", title: found.product.title, description: text, images },
  };
}

function Stars({ value }: { value: number }) {
  return (
    <span className="text-bark" aria-label={`${value.toFixed(1)} out of 5`}>
      {"★★★★★".slice(0, Math.round(value))}
      <span className="text-bark/25">{"★★★★★".slice(Math.round(value))}</span>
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
  const shopper = await currentCustomer();
  if (shopper) await recordProductView(shopper.id, product.id).catch(() => {});

  // One hanger per colour: its front mockup, and a back mockup if the photos have one ("…-black-back-…").
  const colourIndex = product.optionNames.findIndex(isColourOption);
  const wardrobe: WardrobeItem[] = [];
  if (colourIndex >= 0) {
    for (const v of variants) {
      const colour = v.options[colourIndex];
      if (!colour || !v.imageUrl || wardrobe.some((w) => w.colour === colour)) continue;
      const slug = slugify(colour);
      const back = product.images.find((u) => new RegExp(`${slug}[-_]back|back[-_]${slug}`, "i").test(u.split("?")[0])) ?? null;
      wardrobe.push({ colour, front: v.imageUrl, back });
    }
  }
  const { html: description, guide } = splitSizeGuide(sanitizeHtml(product.descriptionHtml));
  const country = (await headers()).get("cf-ipcountry");
  const estimate = product.fulfillment === "manual" ? null : deliveryEstimate(country);

  return (
    <div className="mx-auto max-w-[1200px] px-4 py-8 md:px-12 md:py-10">
      <ViewContentEvent
        handle={product.handle}
        title={product.title}
        priceCents={(variants.find((v) => v.available) ?? variants[0])?.priceCents ?? 0}
        currency={storeCurrency()}
      />
      <ProductView
        handle={product.handle}
        title={product.title}
        brandName={product.brand === "wellness" ? "WellnessGeeks" : "AttireGeeks"}
        images={product.images}
        optionNames={product.optionNames}
        currency={storeCurrency()}
        sizeGuide={guide}
        metric={!!country && !["CA", "US", "GB"].includes(country)}
        promises={<Promises estimate={estimate} />}
        wardrobe={wardrobe}
        description={
          description && (
            <section aria-labelledby="description" className="min-w-0 md:col-start-1">
              <h2 id="description" className="text-lg font-medium text-bark">
                Description
              </h2>
              <div className="prose-store mt-3 leading-relaxed" dangerouslySetInnerHTML={{ __html: description }} />
            </section>
          )
        }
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
          <a href="#reviews" className="mt-5 flex items-center gap-2 text-sm text-bark">
            <Stars value={reviews.average} /> {reviews.average.toFixed(1)} ({reviews.rows.length} reviews)
          </a>
        )}
      </ProductView>

      {reviews.rows.length > 0 && (
        <section id="reviews" className="mt-16">
          <h2 className="shop-heading text-2xl">Customer Reviews</h2>
          <div className="mt-3 flex items-center gap-3 text-bark">
            <Stars value={reviews.average} /> {reviews.average.toFixed(2)} out of 5 · Based on {reviews.rows.length} review{reviews.rows.length === 1 ? "" : "s"}
          </div>
          <ul className="mt-6 grid gap-4 md:grid-cols-2">
            {reviews.rows.slice(0, 50).map((r) => (
              <li key={r.id} className="shop-card p-5">
                <Stars value={r.rating} />
                {r.title && <div className="mt-2 font-semibold text-bark">{r.title}</div>}
                <p className="mt-1 text-sm text-mute">{r.body}</p>
                <div className="mt-3 text-xs text-mute">
                  {r.reviewerName}
                  {r.verified && <span className="text-bark"> · Verified buyer</span>}
                  {r.reviewedAt ? ` · ${r.reviewedAt.toLocaleDateString("en-CA", { year: "numeric", month: "short", day: "numeric" })}` : ""}
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-xs text-mute">Bought this? Review it from the link in your shipping email.</p>
        </section>
      )}
    </div>
  );
}
