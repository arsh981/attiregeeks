import { HubBar } from "@/components/hub-bar";
import { SiteFooter, SiteHeader } from "@/components/site";
import { lux } from "../lux";

/** Public legal pages (needed for the Clover App Market and app stores). */
export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`${lux} flex min-h-screen flex-col bg-white`}>
      <HubBar />
      <SiteHeader />
      <main className="mx-auto w-full max-w-3xl flex-1 px-5 py-14">
        <article className="space-y-4 text-[15px] leading-7 text-slate-700 [&_h1]:text-4xl [&_h1]:text-slate-900 [&_h2]:mt-8 [&_h2]:text-2xl [&_h2]:text-slate-900 [&_li]:ml-5 [&_li]:list-disc">
          {children}
        </article>
      </main>
      <SiteFooter />
    </div>
  );
}
