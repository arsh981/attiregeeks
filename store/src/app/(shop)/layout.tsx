import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { CartLink, CartProvider } from "@/components/cart";
import { LiveChat } from "@/components/live-chat";
import { SupportChat } from "@/components/support-chat";
import { Newsletter } from "@/components/newsletter";
import { SiteHeader } from "@/components/site-header";
import { Starfield } from "@/components/starfield";
import { Analytics } from "@/components/analytics";
import { SocialIcon } from "@/components/icons";
import { SHOP_MENU } from "@/lib/collections";
import { storeCurrency } from "@/server/config";
import { getSite } from "@/server/site";
import { getTheme } from "@/server/theme";
import {
  announcement,
  FOOTER_ABOUT,
  HELP_LINKS,
  logoFor,
  PAYMENT_METHODS,
  POLICY_LINKS,
  SOCIALS,
  liveChatIds,
  whatsappLink,
} from "@/lib/storefront";

function Chevron() {
  return (
    <svg viewBox="0 0 10 6" className="h-2 w-2.5" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
      <path d="m1 1 4 4 4-4" />
    </svg>
  );
}

/** The Shop mega menu: Essentials, Graphic T-Shirts, Graphic Hoodies, Accessories, like the live site. */
function ShopMenu() {
  return (
    <li className="menu relative">
      <button type="button" className="flex items-center gap-1.5 py-2 hover:text-white" aria-haspopup="true">
        Shop <Chevron />
      </button>
      <div className="menu-pop absolute top-full left-0 z-30 pt-2">
        <div className="panel-neon grid w-max grid-cols-4 gap-8 px-7 py-5 text-sm">
          {SHOP_MENU.map((g) => (
            <div key={g.title}>
              <div className="mb-2 font-display text-xs font-bold tracking-widest text-neon-sky uppercase">{g.title}</div>
              <ul>
                {g.collections.map((c) => (
                  <li key={c.slug}>
                    <Link href={`/collections/${c.slug}`} className="block py-1.5 whitespace-nowrap text-white/80 hover:text-neon-sky">
                      {c.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <Link href="/collections/all" className="col-span-4 border-t border-white/10 pt-3 text-white/80 hover:text-neon-sky">
            Shop all products →
          </Link>
        </div>
      </div>
    </li>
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
  const theme = await getTheme();
  // The announcement bar is set in /admin/theme (WellnessGeeks keeps the default text).
  const bar = site.brand === "attire" ? theme.announcement : { text: announcement(), link: "/collections/all" };
  const [footerPages] = await Promise.all([
    db.select({ slug: schema.pages.slug, title: schema.pages.title }).from(schema.pages).where(eq(schema.pages.inFooter, true)).orderBy(asc(schema.pages.title)),
  ]);
  // Same order as the live footer: refund, privacy, terms, shipping, contact information, legal notice, then any others.
  const rank = (href: string) => {
    const i = POLICY_LINKS.findIndex((l) => l.href === href);
    return i === -1 ? 99 : i;
  };
  const policies = footerPages.length
    ? footerPages.map((p) => ({ label: p.title, href: `/pages/${p.slug}` })).sort((a, b) => rank(a.href) - rank(b.href))
    : POLICY_LINKS;
  const whatsapp = whatsappLink();
  // Our own AI assistant replaces the WhatsApp button (WhatsApp stays inside it as "Talk to a person").
  // AI_CHAT=0 brings back the WhatsApp button and Tawk.to if it's set up.
  const aiChat = process.env.AI_CHAT !== "0";
  const tawk = aiChat ? null : liveChatIds();
  const currency = storeCurrency().toUpperCase();

  return (
    <CartProvider>
      <Analytics />
      <div className="shop flex min-h-full flex-1 flex-col">
        <Starfield />
        {/* Announcement */}
        <Link href={bar.link || "/collections/all"} className="block border-b border-[var(--shop-line)] bg-night-950/60 py-2.5 text-center text-sm font-medium text-white/90 hover:text-white">
          {bar.text} <span aria-hidden="true">→</span>
        </Link>

        {/* Header */}
        <SiteHeader>
          <div className="mx-auto grid max-w-[1200px] grid-cols-[1fr_auto_1fr] items-center gap-4 px-4 py-2">
            <div>
              <ul className="hidden items-center gap-6 text-[15px] text-white/85 md:flex">
                <li>
                  <Link href="/" className="py-2 hover:text-white">
                    Home
                  </Link>
                </li>
                {site.brand === "attire" ? <ShopMenu /> : <DropMenu label="Shop" links={[{ label: "All products", href: "/collections/all" }]} />}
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
                  <Link href="/collections/all" className="block rounded px-3 py-2 hover:bg-white/5">
                    Shop all
                  </Link>
                  {SHOP_MENU.map((g) => (
                    <details key={g.title} className="group">
                      <summary className="flex cursor-pointer list-none items-center justify-between rounded px-3 py-2 hover:bg-white/5 [&::-webkit-details-marker]:hidden">
                        {g.title} <Chevron />
                      </summary>
                      {g.collections.map((c) => (
                        <Link key={c.slug} href={`/collections/${c.slug}`} className="block rounded py-1.5 pr-3 pl-6 text-white/75 hover:bg-white/5">
                          {c.label}
                        </Link>
                      ))}
                    </details>
                  ))}
                  <div className="mt-2 px-3 text-xs font-bold tracking-widest text-neon-sky uppercase">Help</div>
                  {HELP_LINKS.map((l) => (
                    <Link key={l.href} href={l.href} className="block rounded px-3 py-2 hover:bg-white/5">
                      {l.label}
                    </Link>
                  ))}
                  <Link href="/account" className="mt-2 block rounded border-t border-white/10 px-3 pt-3 pb-2 hover:bg-white/5">
                    Log in / Account
                  </Link>
                </div>
              </details>
            </div>

            <Link href="/" aria-label={site.name} className="justify-self-center">
              <span className="site-logo">
                {/* eslint-disable-next-line @next/next/no-img-element -- logo from the brand's image host */}
                <img src={logoFor(site.brand)} alt={site.name} width={300} height={162} />
              </span>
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
              <Link href="/account" aria-label="Account" className="hidden p-2 hover:text-white md:block">
                <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                  <circle cx="12" cy="8" r="4" />
                  <path d="M4.5 20.5c1.2-3.6 4-5.5 7.5-5.5s6.3 1.9 7.5 5.5" />
                </svg>
              </Link>
              <CartLink />
            </div>
          </div>
        </SiteHeader>

        <main className="flex-1">{children}</main>

        {/* Footer */}
        <footer className="mt-20 border-t border-[var(--shop-line)]">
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

        {aiChat && <SupportChat brandName={site.name} whatsapp={whatsapp} />}
        {!aiChat && whatsapp && (
          <a
            href={whatsapp}
            target="_blank"
            rel="noreferrer"
            aria-label="Chat with AttireGeeks on WhatsApp"
            className="fixed right-4 bottom-4 z-40 inline-flex items-center gap-2 rounded-full bg-whatsapp p-3.5 text-sm md:px-4 md:py-3 font-semibold text-white shadow-[0_6px_24px_rgb(0_0_0/0.4)] hover:brightness-105"
          >
            <SocialIcon name="WhatsApp" className="h-6 w-6 md:h-5 md:w-5" />
            <span className="hidden md:inline">Chat with us</span>
          </a>
        )}
        {tawk && <LiveChat propertyId={tawk.propertyId} widgetId={tawk.widgetId} aboveWhatsApp={Boolean(whatsapp)} />}
      </div>
    </CartProvider>
  );
}
