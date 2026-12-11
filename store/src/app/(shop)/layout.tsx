import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { CartLink, CartProvider } from "@/components/cart";
import { Newsletter } from "@/components/newsletter";
import { SocialIcon } from "@/components/icons";
import { slugify } from "@/lib/money";
import { storeCurrency } from "@/server/config";
import { productTypes } from "@/server/catalog";
import { getSite } from "@/server/site";
import {
  announcement,
  FOOTER_ABOUT,
  HELP_LINKS,
  logoFor,
  OUR_BRANDS,
  PAYMENT_METHODS,
  POLICY_LINKS,
  SOCIALS,
  whatsappLink,
} from "@/lib/storefront";

function Chevron() {
  return (
    <svg viewBox="0 0 10 6" className="h-2 w-2.5" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
      <path d="m1 1 4 4 4-4" />
    </svg>
  );
}

function DropMenu({ label, links }: { label: string; links: { label: string; href: string }[] }) {
  return (
    <li className="menu relative">
      <button type="button" className="flex items-center gap-1.5 py-2 hover:text-white" aria-haspopup="true">
        {label} <Chevron />
      </button>
      <div className="menu-pop absolute top-full left-0 z-30 pt-2">
        <ul className="panel-neon min-w-56 py-2 text-sm">
          {links.map((l) => (
            <li key={l.href}>
              <Link href={l.href} className="block px-5 py-2 text-white/80 hover:bg-white/5 hover:text-neon-sky">
                {l.label}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </li>
  );
}

export default async function ShopLayout({ children }: LayoutProps<"/">) {
  const site = await getSite();
  const [types, footerPages] = await Promise.all([
    productTypes(site.brands),
    db.select({ slug: schema.pages.slug, title: schema.pages.title }).from(schema.pages).where(eq(schema.pages.inFooter, true)).orderBy(asc(schema.pages.title)),
  ]);
  const shopLinks = [{ label: "All products", href: "/collections/all" }, ...types.map((t) => ({ label: t, href: `/collections/${slugify(t)}` }))];
  const policies = footerPages.length ? footerPages.map((p) => ({ label: p.title, href: `/pages/${p.slug}` })) : POLICY_LINKS;
  const whatsapp = whatsappLink();
  const currency = storeCurrency().toUpperCase();

  return (
    <CartProvider>
      <div className="shop flex min-h-full flex-1 flex-col">
        {/* Our brands */}
        <nav aria-label="Our brands" className="no-scrollbar overflow-x-auto border-b border-white/10 bg-black">
          <div className="mx-auto flex w-max items-center gap-2 px-4 py-1.5 font-display text-[11px] font-bold tracking-[0.14em] uppercase">
            <span className="mr-2 text-white/45">Our brands</span>
            {OUR_BRANDS.map((b) => {
              const active = b.brand === site.brand;
              return (
                <Link
                  key={b.label}
                  href={b.href}
                  className={`rounded-full px-3 py-1 ${active ? "bg-gradient-to-r from-[#3d3aa8] to-[#1d5f86] text-white shadow-[0_0_12px_rgb(80_120_255/0.45)]" : "text-white/80 hover:text-white"}`}
                >
                  {b.label}
                </Link>
              );
            })}
          </div>
        </nav>

        {/* Announcement */}
        <Link href="/collections/all" className="block border-b border-[var(--shop-line)] bg-night-950/60 py-2.5 text-center text-sm font-medium text-white/90 hover:text-white">
          {announcement()} <span aria-hidden="true">→</span>
        </Link>

        {/* Header */}
        <header className="sticky top-0 z-20 border-b border-[var(--shop-line)] bg-night-900/90 backdrop-blur">
          <div className="mx-auto grid max-w-6xl grid-cols-[1fr_auto_1fr] items-center gap-4 px-4 py-3 md:py-5">
            <div>
              <ul className="hidden items-center gap-6 text-[15px] text-white/85 md:flex">
                <li>
                  <Link href="/" className="py-2 hover:text-white">
                    Home
                  </Link>
                </li>
                <DropMenu label="Shop" links={shopLinks} />
                <DropMenu label="Help" links={HELP_LINKS} />
              </ul>
              <details className="relative md:hidden">
                <summary className="list-none p-2 text-white/90 [&::-webkit-details-marker]:hidden" aria-label="Menu">
                  <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                    <path d="M4 7h16M4 12h16M4 17h16" />
                  </svg>
                </summary>
                <div className="panel-neon absolute top-full left-0 z-30 mt-2 w-64 p-3 text-sm">
                  <Link href="/" className="block rounded px-3 py-2 hover:bg-white/5">
                    Home
                  </Link>
                  <div className="mt-2 px-3 text-xs font-bold tracking-widest text-neon-sky uppercase">Shop</div>
                  {shopLinks.map((l) => (
                    <Link key={l.href} href={l.href} className="block rounded px-3 py-2 hover:bg-white/5">
                      {l.label}
                    </Link>
                  ))}
                  <div className="mt-2 px-3 text-xs font-bold tracking-widest text-neon-sky uppercase">Help</div>
                  {HELP_LINKS.map((l) => (
                    <Link key={l.href} href={l.href} className="block rounded px-3 py-2 hover:bg-white/5">
                      {l.label}
                    </Link>
                  ))}
                </div>
              </details>
            </div>

            <Link href="/" aria-label={site.name} className="justify-self-center">
              {/* eslint-disable-next-line @next/next/no-img-element -- logo from the brand's image host */}
              <img src={logoFor(site.brand)} alt={site.name} className="logo-glow h-12 w-auto md:h-[88px]" />
            </Link>

            <div className="flex items-center justify-end gap-1 text-white/90 md:gap-3">
              <span className="hidden text-[15px] lg:inline" title="Prices are shown in Canadian dollars. You can pay in your own currency at checkout.">
                Canada | {currency} $
              </span>
              <details className="relative">
                <summary className="list-none p-2 hover:text-white [&::-webkit-details-marker]:hidden" aria-label="Search">
                  <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                    <circle cx="11" cy="11" r="6.5" />
                    <path d="m16 16 4.5 4.5" />
                  </svg>
                </summary>
                <form action="/collections/all" className="panel-neon absolute top-full right-0 z-30 mt-2 flex w-72 gap-2 p-3">
                  <input name="q" type="search" placeholder="Search products" className="field-dark" aria-label="Search products" />
                  <button className="btn-neon px-3 py-2">Go</button>
                </form>
              </details>
              <CartLink />
            </div>
          </div>
        </header>

        <main className="flex-1">{children}</main>

        {/* Footer */}
        <footer className="mt-20 border-t border-[var(--shop-line)] bg-night-950/70">
          <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 md:grid-cols-2">
            <div>
              <p className="max-w-md text-sm leading-relaxed text-white/75">{FOOTER_ABOUT[site.brand]}</p>
              <ul className="mt-5 flex gap-4">
                {SOCIALS.map((s) => (
                  <li key={s.label}>
                    <a href={s.href} target="_blank" rel="noreferrer" aria-label={s.label} className="text-white/80 hover:text-neon-sky">
                      <SocialIcon name={s.label} />
                    </a>
                  </li>
                ))}
              </ul>
            </div>
            <Newsletter brandName={site.name} />
          </div>
          <div className="border-t border-white/10">
            <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-6 text-xs text-white/60 md:flex-row md:items-center md:justify-between">
              <ul className="flex flex-wrap gap-2" aria-label="Payment methods">
                {PAYMENT_METHODS.map((m) => (
                  <li key={m} className="rounded border border-white/20 bg-white/5 px-2 py-1 text-[10px] font-semibold tracking-wide text-white/80">
                    {m}
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                <span>
                  © {new Date().getFullYear()},{" "}
                  <Link href="/" className="hover:text-white">
                    {site.name}
                  </Link>
                </span>
                {policies.map((p) => (
                  <span key={p.href}>
                    ·{" "}
                    <Link href={p.href} className="hover:text-white">
                      {p.label}
                    </Link>
                  </span>
                ))}
              </div>
            </div>
          </div>
        </footer>

        {whatsapp && (
          <a
            href={whatsapp}
            target="_blank"
            rel="noreferrer"
            aria-label="Chat with AttireGeeks on WhatsApp"
            className="fixed right-4 bottom-4 z-40 inline-flex items-center gap-2 rounded-full bg-whatsapp px-4 py-3 text-sm font-semibold text-white shadow-[0_6px_24px_rgb(0_0_0/0.4)] hover:brightness-105"
          >
            <SocialIcon name="WhatsApp" className="h-5 w-5" />
            Chat with us
          </a>
        )}
      </div>
    </CartProvider>
  );
}
