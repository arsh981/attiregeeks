import Link from "next/link";
import { formatMoney } from "@/lib/money";

/** "$80.00 CAD", like the old shop. */
export function formatPrice(cents: number, currency: string) {
  return `${formatMoney(cents, currency).replace(/^CA/, "")} ${currency.toUpperCase()}`;
}

export function ProductCard(props: { handle: string; title: string; image?: string; hoverImage?: string; fromCents?: number; single?: boolean; currency: string }) {
  return (
    <Link href={`/products/${props.handle}`} className="product-card group flex h-full flex-col">
      <div className="product-photo relative aspect-square overflow-hidden rounded-[18px] bg-tile">
        {props.image ? (
          // eslint-disable-next-line @next/next/no-img-element -- images come from Printful/Shopify CDNs
          <img src={props.image} alt={props.title} loading="lazy" className="h-full w-full object-cover p-[6%] mix-blend-multiply transition duration-500 group-hover:scale-[1.03]" />
        ) : null}
        {props.hoverImage ? (
          <span className="absolute inset-0 bg-tile opacity-0 transition duration-500 group-hover:opacity-100">
            {/* eslint-disable-next-line @next/next/no-img-element -- second photo shown on hover, like the live theme */}
            <img src={props.hoverImage} alt="" loading="lazy" className="h-full w-full object-cover p-[6%] mix-blend-multiply" />
          </span>
        ) : null}
      </div>
      <div className="flex flex-1 flex-col product-info px-0.5 pt-3.5">
        <div className="text-[15px] leading-snug text-bark">{props.title}</div>
        {props.fromCents !== undefined && (
          <div className="price mt-1 text-[15px] text-mute">
            {props.single ? "" : "From "}
            {formatPrice(props.fromCents, props.currency)}
          </div>
        )}
      </div>
    </Link>
  );
}
