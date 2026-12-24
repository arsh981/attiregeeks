import { priceRanges } from "@/server/catalog";
import { storeCurrency } from "@/server/config";
import { ProductCard } from "./product-card";
import type { schema } from "@/db";

export async function ProductGrid({ products, layout = "grid" }: { products: (typeof schema.products.$inferSelect)[]; layout?: "grid" | "row" }) {
  const prices = await priceRanges(products.map((p) => p.id));
  const currency = storeCurrency();
  if (!products.length) return <p className="py-16 text-center text-mute">No products here yet.</p>;
  const cls =
    layout === "row"
      ? "grid auto-cols-[minmax(220px,340px)] grid-flow-col gap-3 md:auto-cols-[340px]"
      : "product-grid grid grid-cols-2 gap-x-3 gap-y-8 md:grid-cols-3 md:gap-x-5 md:gap-y-11 lg:grid-cols-4";
  return (
    <ul className={cls}>
      {products.map((p) => {
        const r = prices.get(p.id);
        return (
          <li key={p.id}>
            <ProductCard handle={p.handle} title={p.title} image={p.images[0]} hoverImage={p.images[1]} fromCents={r?.min} single={!!r && r.min === r.max} currency={currency} />
          </li>
        );
      })}
    </ul>
  );
}
