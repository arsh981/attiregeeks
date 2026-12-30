import type { Metadata } from "next";
import { Figtree, Inter, Marcellus, Montserrat } from "next/font/google";
import { getSite } from "@/server/site";
import { getTheme } from "@/server/theme";
import { absoluteUrl, iconsFor, SHARE_IMAGES } from "@/lib/storefront";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
// The storefront: Marcellus for titles, Figtree for everything else.
const figtree = Figtree({ variable: "--font-figtree-face", subsets: ["latin"] });
const marcellus = Marcellus({ variable: "--font-marcellus", subsets: ["latin"], weight: "400" });
// Only for the original dark look, so it is fetched when used, not preloaded.
const montserrat = Montserrat({ variable: "--font-montserrat", subsets: ["latin"], weight: ["600", "700", "800"], preload: false });

/** Home page title and description, copied from the live Shopify store so search results stay the same. */
const HOME_SEO: Partial<Record<string, { title: string; description: string }>> = {
  attire: {
    title: "AttireGeeks – Believe in God | Faith-Inspired Streetwear",
    description: "Faith-inspired hoodies and tees with messages of faith, love and grit. Printed to order and shipped worldwide. Believe in God.",
  },
};

export async function generateMetadata(): Promise<Metadata> {
  const site = await getSite();
  const home = HOME_SEO[site.brand] ?? { title: `${site.name} | ${site.tagline}`, description: site.tagline };
  const image = { url: absoluteUrl(SHARE_IMAGES[site.brand], site.origin), width: 1200, height: 628, alt: site.name };
  const { favicon, appleIcon } = (await getTheme()).brand;
  return {
    icons: site.brand === "attire" ? iconsFor(favicon, appleIcon) : iconsFor("", ""),
    metadataBase: new URL(site.origin),
    title: { default: home.title, template: `%s – ${site.name}` },
    description: home.description,
    openGraph: { siteName: site.name, type: "website", title: home.title, description: home.description, images: [image] },
    twitter: { card: "summary_large_image", title: home.title, description: home.description, images: [image.url] },
  };
}

/** Shared shell. The storefront look lives in (shop)/layout.tsx; /admin stays plain. */
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} ${figtree.variable} ${marcellus.variable} ${montserrat.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col bg-white font-sans text-ink">{children}</body>
    </html>
  );
}
