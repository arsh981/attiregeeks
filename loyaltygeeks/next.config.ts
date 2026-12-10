import type { NextConfig } from "next";

// Served at hub.attiregeeks.com/loyalty: the hub's Vercel project rewrites
// /loyalty/* to this app. Leave BASE_PATH unset to run at / locally.
const basePath = process.env.BASE_PATH || undefined;
// Hosts allowed to submit forms (server actions) through that rewrite, e.g. "hub.attiregeeks.com".
const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const nextConfig: NextConfig = {
  basePath,
  cacheComponents: true,
  partialPrefetching: true,
  experimental: allowedOrigins.length ? { serverActions: { allowedOrigins } } : undefined,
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
