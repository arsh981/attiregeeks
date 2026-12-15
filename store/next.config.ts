import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The admin import can take an uploaded Shopify products.json (a few MB).
  experimental: { serverActions: { bodySizeLimit: "15mb" } },
  // Old Shopify links keep working.
  async redirects() {
    return [
      { source: "/policies/:slug", destination: "/pages/:slug", permanent: true },
      { source: "/collections/:c/products/:handle", destination: "/products/:handle", permanent: true },
      { source: "/products", destination: "/collections/all", permanent: true },
      { source: "/collections", destination: "/collections/all", permanent: false },
      // Shopify collections and pages whose address changed (from the live sitemap, Dec 2026).
      { source: "/collections/attiregeeks-love-tees-wear-what-you-feel", destination: "/collections/love-t-shirts", permanent: true },
      { source: "/collections/attiregeeks-motivational-hoodies-wear-the-mindset", destination: "/collections/motivational-hoodies", permanent: true },
      { source: "/collections/attiregeeks-graphics-t-shirts-designed-to-speak-built-to-last", destination: "/collections/typography-t-shirts", permanent: true },
      { source: "/collections/attiregeeks-graphics-hoodies-designed-to-speak-built-to-last", destination: "/collections/typography-hoodies", permanent: true },
      { source: "/collections/clothing-sale", destination: "/collections/all", permanent: true },
      { source: "/collections/frontpage", destination: "/", permanent: true },
      { source: "/pages/faq-attiregeeks-believe-in-god", destination: "/pages/faq", permanent: true },
      { source: "/search", destination: "/collections/all", permanent: false },
      { source: "/account/addresses", destination: "/account", permanent: true },
      // Shopify pages that moved off attiregeeks.com (Shopify closed Dec 14, 2026).
      { source: "/pages/signage:rest(.*)", destination: "https://hub.attiregeeks.com/signage/", permanent: true },
      { source: "/pages/loyalty:rest(.*)", destination: "https://hub.attiregeeks.com/loyalty", permanent: true },
      { source: "/pages/wellness:rest(.*)", destination: "/", permanent: false },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;

// Lets `next dev` use the local Cloudflare bindings (D1) from wrangler.jsonc.
// remoteBindings off: the AI binding would otherwise need a Cloudflare login
// during builds; locally the briefing just goes out without its AI summary.
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";
initOpenNextCloudflareForDev({ remoteBindings: false });
