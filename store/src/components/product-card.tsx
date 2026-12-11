import Link from "next/link";
import { formatMoney } from "@/lib/money";

export function ProductCard(props: { handle: string; title: string; image?: string; fromCents?: number; currency: string }) {
  return (
    <Link href={`/products/${props.handle}`} className="group block">
      <div className="aspect-square overflow-hidden rounded-2xl bg-neutral-100">
        {props.image ? (
          // eslint-disable-next-line @next/next/no-img-element -- images come from Printful/Shopify CDNs
          <img src={props.image} alt={props.title} loading="lazy" className="h-full w-full object-cover transition duration-300 group-hover:scale-105" />
        ) : null}
      </div>
      <div className="mt-3 text-sm font-medium leading-snug">{props.title}</div>
      {props.fromCents !== undefined && <div className="mt-0.5 text-sm text-neutral-500">From {formatMoney(props.fromCents, props.currency)}</div>}
    </Link>
  );
}
