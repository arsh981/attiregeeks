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
