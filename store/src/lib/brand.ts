export type Brand = "attire" | "wellness";

export const BRANDS: Record<Brand, { name: string; tagline: string }> = {
  attire: { name: "AttireGeeks", tagline: "Faith-inspired streetwear. Wear what you believe." },
  wellness: { name: "WellnessGeeks", tagline: "Pure Himalayan shilajit, shipped by our team." },
};

/**
 * Which brand a request is for, from its host. wellness.<anything> is the
 * WellnessGeeks site; everything else is AttireGeeks. WELLNESS_HOSTS can list
 * extra hosts (comma separated), e.g. a Vercel preview URL.
 */
export function brandForHost(host: string | null | undefined, wellnessHosts = process.env.WELLNESS_HOSTS ?? ""): Brand {
  const h = (host ?? "").toLowerCase().split(":")[0];
  const extra = wellnessHosts.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (h.startsWith("wellness.") || extra.includes(h)) return "wellness";
  return "attire";
}

/**
 * Which products a site shows. Until the wellness site launches
 * (WELLNESS_SITE_LIVE=1), the main store keeps selling wellness products too.
 */
export function brandsShownOn(brand: Brand, wellnessLive = process.env.WELLNESS_SITE_LIVE === "1"): Brand[] {
  if (brand === "wellness") return ["wellness"];
  return wellnessLive ? ["attire"] : ["attire", "wellness"];
}
