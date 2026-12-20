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
  // Cache Components aren't fully supported on Cloudflare Workers yet (OpenNext), so
  // every page renders per request instead (see `dynamic` in src/app/layout.tsx).
  // Keep the Postgres driver out of the Next bundle so the Cloudflare build picks its
  // "workerd" entry, which talks to the database over Workers sockets (with TLS for Neon).
  // Bundled, it would use the Node entry, whose TLS upgrade doesn't work on Workers.
  serverExternalPackages: ["postgres"],
  experimental: {
    // Card design uploads send a logo and banner in several sizes (PNG), well over the 1 MB default.
    serverActions: { bodySizeLimit: "10mb", ...(allowedOrigins.length && { allowedOrigins }) },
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
