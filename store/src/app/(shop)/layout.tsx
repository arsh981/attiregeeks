import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { CartLink, CartProvider } from "@/components/cart";
import { LiveChat } from "@/components/live-chat";
import { SupportChat } from "@/components/support-chat";
import { OfferBar } from "@/components/offer-bar";
import { Newsletter } from "@/components/newsletter";
import { SiteHeader } from "@/components/site-header";
import { Analytics } from "@/components/analytics";
import { Starfield } from "@/components/starfield";
import { SocialIcon } from "@/components/icons";
import { SHOP_MENU } from "@/lib/collections";
import { storeCurrency } from "@/server/config";
import { currentCustomer } from "@/lib/customer-auth";
import { hasOrdered } from "@/server/discounts";
import { getSite } from "@/server/site";
import { getTheme } from "@/server/theme";
import { CHANNEL_LABEL } from "@/lib/whatsapp-channel";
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
      <button type="button" className="flex items-center gap-1.5 py-2 underline-offset-4 hover:underline" aria-haspopup="true">
        Shop <Chevron />
      </button>
      <div className="menu-pop absolute top-full left-0 z-30 pt-2">
        <div className="shop-pop grid w-max grid-cols-4 gap-8 px-7 py-5 text-sm">
          {SHOP_MENU.map((g) => (
            <div key={g.title}>
              <div className="shop-label mb-2">{g.title}</div>
              <ul>
                {g.collections.map((c) => (
                  <li key={c.slug}>
                    <Link href={`/collections/${c.slug}`} className="block py-1.5 whitespace-nowrap text-mute hover:text-bark">
                      {c.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <Link href="/collections/all" className="col-span-4 border-t border-line pt-3 text-bark underline-offset-4 hover:underline">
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
      <button type="button" className="flex items-center gap-1.5 py-2 underline-offset-4 hover:underline" aria-haspopup="true">
        {label} <Chevron />
      </button>
      <div className="menu-pop absolute top-full left-0 z-30 pt-2">
        <ul className="shop-pop min-w-56 py-2 text-sm">
          {links.map((l) => (
            <li key={l.href}>
              <Link href={l.href} className="block px-5 py-2 text-mute hover:bg-tile hover:text-bark">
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
  // The new visitor offer isn't shown to a signed-in customer who has already ordered.
  const customer = site.brand === "attire" && theme.offer.show ? await currentCustomer() : null;
  const offer = site.brand === "attire" && theme.offer.show && !(customer && (await hasOrdered({ email: customer.email, customerId: customer.id })));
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
      <div className="shop flex min-h-full flex-1 flex-col" data-look={theme.look.style}>
        {theme.look.style === "night" && <Starfield />}
        {/* Announcement */}
        <Link href={bar.link || "/collections/all"} className="announce block bg-[#dcd7ce] px-4 py-2.5 text-center text-[13px] text-bark hover:underline">
          {bar.text} <span aria-hidden="true">→</span>
        </Link>

        {/* Header */}
        <SiteHeader>
          <div className="mx-auto grid shop-wide grid-cols-[1fr_auto_1fr] items-center gap-4 px-4 py-2.5 md:py-4">
            <div>
              <ul className="hidden items-center gap-6 text-[15px] text-bark md:flex">
                <li>
                  <Link href="/" className="py-2 underline-offset-4 hover:underline">
                    Home
                  </Link>
                </li>
                {site.brand === "attire" ? <ShopMenu /> : <DropMenu label="Shop" links={[{ label: "All products", href: "/collections/all" }]} />}
                <DropMenu label="Help" links={HELP_LINKS} />
              </ul>
              <details className="relative md:hidden">
                <summary className="list-none p-2 text-bark [&::-webkit-details-marker]:hidden" aria-label="Menu">
                  <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                    <path d="M4 7h16M4 12h16M4 17h16" />
                  </svg>
                </summary>
                <div className="shop-pop absolute top-full left-0 z-30 mt-2 w-64 p-3 text-sm">
                  <Link href="/" className="block rounded px-3 py-2 hover:bg-tile">
                    Home
                  </Link>
                  <Link href="/collections/all" className="block rounded px-3 py-2 hover:bg-tile">
                    Shop all
                  </Link>
                  {SHOP_MENU.map((g) => (
                    <details key={g.title} className="group">
                      <summary className="flex cursor-pointer list-none items-center justify-between rounded px-3 py-2 hover:bg-tile [&::-webkit-details-marker]:hidden">
                        {g.title} <Chevron />
                      </summary>
                      {g.collections.map((c) => (
                        <Link key={c.slug} href={`/collections/${c.slug}`} className="block rounded py-1.5 pr-3 pl-6 text-mute hover:bg-tile">
                          {c.label}
                        </Link>
                      ))}
                    </details>
                  ))}
                  <div className="shop-label mt-2 px-3">Help</div>
                  {HELP_LINKS.map((l) => (
                    <Link key={l.href} href={l.href} className="block rounded px-3 py-2 hover:bg-tile">
                      {l.label}
                    </Link>
                  ))}
                  <Link href="/account" className="mt-2 block rounded border-t border-line px-3 pt-3 pb-2 hover:bg-tile">
                    Log in / Account
                  </Link>
                </div>
              </details>
            </div>

            <Link href="/" aria-label={site.name} className="justify-self-center">
              <span className="site-logo">
                {/* eslint-disable-next-line @next/next/no-img-element -- logo from the brand's image host */}
                <img src={logoFor(site.brand, theme.brand.logo)} alt={site.name} width={300} height={162} />
              </span>
            </Link>

            <div className="flex items-center justify-end gap-1 text-bark md:gap-3">
              <span className="hidden text-[15px] lg:inline" title="Prices are shown in Canadian dollars. You can pay in your own currency at checkout.">
                Canada | {currency} $
              </span>
              <details className="relative">
                <summary className="list-none p-2 hover:text-bark [&::-webkit-details-marker]:hidden" aria-label="Search">
                  <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                    <circle cx="11" cy="11" r="6.5" />
                    <path d="m16 16 4.5 4.5" />
                  </svg>
                </summary>
                <form action="/collections/all" className="shop-pop absolute top-full right-0 z-30 mt-2 flex w-72 gap-2 p-3">
                  <input name="q" type="search" placeholder="Search products" className="shop-field" aria-label="Search products" />
                  <button className="btn-shop px-4 py-2">Go</button>
                </form>
              </details>
              <Link href="/account" aria-label="Account" className="hidden p-2 hover:text-bark md:block">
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
        <footer className="shop-footer mt-28 bg-sand">
          <div className="mx-auto grid shop-wide gap-10 px-4 py-12 md:grid-cols-2">
            <div>
              <p className="max-w-md text-sm leading-relaxed text-mute">{FOOTER_ABOUT[site.brand]}</p>
              <ul className="mt-5 flex gap-4">
                {SOCIALS.map((s) => (
                  <li key={s.label}>
                    <a href={s.href} target="_blank" rel="noreferrer" aria-label={s.label} className="text-mute hover:text-bark">
                      <SocialIcon name={s.label} />
                    </a>
                  </li>
                ))}
              </ul>
            </div>
            <div className="md:justify-self-end">
              <Newsletter brandName={site.name} />
              {site.brand === "attire" && theme.whatsapp.channel && (
                <a href={theme.whatsapp.channel} target="_blank" rel="noreferrer" className="mt-5 inline-flex items-center gap-2 text-sm text-bark underline-offset-4 hover:underline">
                  <SocialIcon name="WhatsApp" className="h-5 w-5" />
                  {CHANNEL_LABEL}
                </a>
              )}
            </div>
          </div>
          <div className="border-t border-[#d0c9be]">
            <div className="mx-auto flex shop-wide flex-col gap-4 px-4 py-6 text-xs text-mute md:flex-row md:items-center md:justify-between">
              <ul className="flex flex-wrap gap-2" aria-label="Payment methods">
                {PAYMENT_METHODS.map((m) => (
                  <li key={m} className="rounded border border-[#c8c1b5] px-2 py-1 text-[10px] font-semibold text-mute">
                    {m}
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                <span>
                  © {new Date().getFullYear()},{" "}
                  <Link href="/" className="hover:text-bark">
                    {site.name}
                  </Link>
                </span>
                {policies.map((p) => (
                  <span key={p.href}>
                    ·{" "}
                    <Link href={p.href} className="hover:text-bark">
                      {p.label}
                    </Link>
                  </span>
                ))}
              </div>
            </div>
          </div>
        </footer>

        {site.brand === "attire" && <OfferBar percent={theme.offer.percent} show={offer} />}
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
