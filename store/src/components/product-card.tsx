import Link from "next/link";
import { formatMoney } from "@/lib/money";

/** "$80.00 CAD", like the old shop. */
export function formatPrice(cents: number, currency: string) {
  return `${formatMoney(cents, currency).replace(/^CA/, "")} ${currency.toUpperCase()}`;
}

export function ProductCard(props: { handle: string; title: string; image?: string; hoverImage?: string; fromCents?: number; single?: boolean; currency: string }) {
  return (
    <Link href={`/products/${props.handle}`} className="card-neon card-glow group flex h-full flex-col">
      <div className="relative aspect-square overflow-hidden bg-gradient-to-b from-[#e6ecff] to-[#a9dcff]">
        {props.image ? (
          // eslint-disable-next-line @next/next/no-img-element -- images come from Printful/Shopify CDNs
          <img src={props.image} alt={props.title} loading="lazy" className="h-full w-full object-cover mix-blend-multiply transition duration-500 group-hover:scale-105" />
        ) : null}
        {props.hoverImage ? (
          <span className="absolute inset-0 bg-gradient-to-b from-[#e6ecff] to-[#a9dcff] opacity-0 transition duration-500 group-hover:opacity-100">
            {/* eslint-disable-next-line @next/next/no-img-element -- second photo shown on hover, like the live theme */}
            <img src={props.hoverImage} alt="" loading="lazy" className="h-full w-full object-cover mix-blend-multiply" />
          </span>
        ) : null}
      </div>
      <div className="flex flex-1 flex-col px-3 pt-3 pb-4 md:px-4">
        <div className="text-[15px] leading-snug font-semibold text-white">{props.title}</div>
        {props.fromCents !== undefined && (
          <div className="mt-1 text-[15px] font-bold text-gold">
            {props.single ? "" : "From "}
            {formatPrice(props.fromCents, props.currency)}
          </div>
        )}
      </div>
    </Link>
  );
}
