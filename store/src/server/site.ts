import "server-only";
import { headers } from "next/headers";
import { BRANDS, brandForHost, brandsShownOn } from "@/lib/brand";

/** The brand for this request (from its host) and which products it shows. */
export async function getSite() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const brand = brandForHost(host);
  const proto = h.get("x-forwarded-proto") ?? (host?.startsWith("localhost") ? "http" : "https");
  return { brand, brands: brandsShownOn(brand), origin: `${proto}://${host}`, ...BRANDS[brand] };
}
