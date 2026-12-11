import { fromPrices } from "@/server/catalog";
import { storeCurrency } from "@/server/config";
import { ProductCard } from "./product-card";
import type { schema } from "@/db";

export async function ProductGrid({ products }: { products: (typeof schema.products.$inferSelect)[] }) {
  const prices = await fromPrices(products.map((p) => p.id));
  const currency = storeCurrency();
  if (!products.length) return <p className="py-16 text-center text-neutral-500">No products here yet.</p>;
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-3 lg:grid-cols-4">
      {products.map((p) => (
        <ProductCard key={p.id} handle={p.handle} title={p.title} image={p.images[0]} fromCents={prices.get(p.id)} currency={currency} />
      ))}
    </div>
  );
}
