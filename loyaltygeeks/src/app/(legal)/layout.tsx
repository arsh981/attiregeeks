import Link from "next/link";
import { HubBar } from "@/components/hub-bar";

/** Public legal pages (needed for the Clover App Market and app stores). */
export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-white">
      <HubBar />
      <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-12">
        <article className="space-y-4 text-[15px] leading-7 text-slate-700 [&_h1]:text-3xl [&_h1]:font-bold [&_h1]:text-slate-900 [&_h2]:mt-8 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-slate-900 [&_li]:ml-5 [&_li]:list-disc">
          {children}
        </article>
      </main>
      <footer className="flex justify-center gap-6 py-8 text-sm text-slate-400">
        <Link href="/">LoyaltyGeeks</Link>
        <Link href="/privacy">Privacy</Link>
        <Link href="/terms">Terms</Link>
        <Link href="/support">Support</Link>
      </footer>
    </div>
  );
}
