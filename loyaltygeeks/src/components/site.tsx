import Link from "next/link";
import { Wordmark } from "./icons";
import { HUB_URL } from "./hub-bar";

export const siteBtn = {
  gold: "inline-flex min-h-[50px] items-center justify-center rounded-md bg-gold px-6 font-semibold text-plum transition-colors hover:bg-gold-light",
  line: "inline-flex min-h-[50px] items-center justify-center rounded-md border border-[#8f7199] px-6 font-semibold text-white transition-colors hover:border-white",
  dark: "inline-flex min-h-[50px] items-center justify-center rounded-md bg-plum px-6 font-semibold text-white transition-colors hover:bg-brand-600",
};

/** Top bar of the public LoyaltyGeeks pages. */
export function SiteHeader() {
  return (
    <header className="sticky top-0 z-30 bg-plum text-white">
      <div className="mx-auto flex h-[68px] max-w-6xl items-center gap-7 px-5">
        <Link href="/">
          <Wordmark dark />
        </Link>
        <nav className="ml-auto flex items-center gap-7 text-[#e9dcee]" aria-label="Main">
          <Link href="/#features" className="hidden hover:text-white md:block">
            Features
          </Link>
          <Link href="/#pricing" className="hidden hover:text-white md:block">
            Pricing
          </Link>
          <Link href="/scanner" className="hidden hover:text-white md:block">
            Staff scanner
          </Link>
          <Link href="/login" className="rounded-md border border-[#7f6089] px-4 py-2 font-semibold text-white hover:border-white">
            Log in
          </Link>
        </nav>
      </div>
    </header>
  );
}

const LINK = "py-1.5 text-[#dccbe1] hover:text-white hover:underline";

export function SiteFooter() {
  return (
    <footer className="bg-plum py-14 text-white">
      <div className="mx-auto grid max-w-6xl grid-cols-2 gap-8 px-5 sm:grid-cols-[1.6fr_1fr_1fr_1fr]">
        <div className="col-span-2 sm:col-span-1">
          <Wordmark dark />
          <p className="mt-3 text-[15px] text-[#cdb9d4]">Part of Geeks Hub, by AttireGeeks.</p>
        </div>
        <nav className="flex flex-col items-start" aria-label="LoyaltyGeeks">
          <b className="mb-1.5 font-semibold">LoyaltyGeeks</b>
          <Link className={LINK} href="/login">Log in</Link>
          <Link className={LINK} href="/signup">Start free</Link>
          <Link className={LINK} href="/scanner">Staff scanner</Link>
        </nav>
        <nav className="flex flex-col items-start" aria-label="Help">
          <b className="mb-1.5 font-semibold">Help</b>
          <Link className={LINK} href="/support">Support</Link>
          <Link className={LINK} href="/privacy">Privacy</Link>
          <Link className={LINK} href="/terms">Terms</Link>
        </nav>
        <nav className="flex flex-col items-start" aria-label="Geeks Hub">
          <b className="mb-1.5 font-semibold">Geeks Hub</b>
          <a className={LINK} href={HUB_URL}>Home</a>
          <a className={LINK} href={`${HUB_URL}/signagegeeks/`}>SignageGeeks</a>
          <a className={LINK} href="https://attiregeeks.com">AttireGeeks shop</a>
        </nav>
      </div>
    </footer>
  );
}
