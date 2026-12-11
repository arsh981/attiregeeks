import type { Metadata } from "next";
import Link from "next/link";
import { Geist } from "next/font/google";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { CartLink, CartProvider } from "@/components/cart";
import { getSite } from "@/server/site";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });

export async function generateMetadata(): Promise<Metadata> {
  const site = await getSite();
  return { title: { default: `${site.name} | ${site.tagline}`, template: `%s | ${site.name}` }, description: site.tagline };
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const site = await getSite();
  const footerPages = await db
    .select({ slug: schema.pages.slug, title: schema.pages.title })
    .from(schema.pages)
    .where(eq(schema.pages.inFooter, true))
    .orderBy(asc(schema.pages.title));
  return (
    <html lang="en" className={`${geistSans.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col bg-white font-sans text-ink">
        <CartProvider>
          <div className="bg-ink py-2 text-center text-xs tracking-wide text-white">
            Made to order · Ships worldwide · Pay in your own currency
          </div>
          <header className="sticky top-0 z-20 border-b border-black/5 bg-white/90 backdrop-blur">
            <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4">
              <Link href="/" className="text-xl font-black tracking-tight uppercase">
                {site.name}
              </Link>
              <nav className="flex items-center gap-5 text-sm">
                <Link href="/collections/all" className="hidden hover:text-accent-600 sm:inline">
                  Shop
                </Link>
                <CartLink />
              </nav>
            </div>
          </header>
          <main className="flex-1">{children}</main>
          <footer className="mt-16 border-t border-black/5 bg-neutral-50">
            <div className="mx-auto grid max-w-6xl gap-6 px-4 py-10 text-sm sm:grid-cols-2">
              <div>
                <div className="font-black uppercase">{site.name}</div>
                <p className="mt-1 text-neutral-500">{site.tagline}</p>
              </div>
              <ul className="flex flex-wrap gap-x-5 gap-y-2 text-neutral-600 sm:justify-end">
                {footerPages.map((p) => (
                  <li key={p.slug}>
                    <Link href={`/pages/${p.slug}`} className="hover:text-ink">
                      {p.title}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </footer>
        </CartProvider>
      </body>
    </html>
  );
}
