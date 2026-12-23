import Link from "next/link";
import { Icon, Logo, type IconName } from "@/components/icons";
import { HubBar } from "@/components/hub-bar";

const FEATURES: { icon: IconName; title: string; body: string }[] = [
  { icon: "bag", title: "Online ordering", body: "A pickup ordering page for every location, with a live order board for your staff." },
  { icon: "gift", title: "Loyalty points", body: "Customers earn the same points online and at the counter, at any of your locations." },
  { icon: "users", title: "One customer list", body: "Every order, visit, point and review lands on one profile. Build segments in a click." },
  { icon: "sparkle", title: "AI review replies", body: "Ask happy customers for reviews and get on-brand replies drafted for every review." },
  { icon: "zap", title: "Automations", body: "Win back lapsed regulars and send birthday treats by email and text, on autopilot." },
  { icon: "pin", title: "Multi-location & franchise", body: "Run many stores under one brand and give each franchisee their own login." },
];

function Preview() {
  const bars = [38, 52, 44, 70, 62, 84, 96];
  return (
    <div className="relative mx-auto mt-16 max-w-4xl">
      <div className="bg-brand-gradient absolute inset-x-10 -top-6 bottom-6 rounded-[2rem] opacity-20 blur-2xl" />
      <div className="relative rounded-3xl bg-white p-4 shadow-2xl shadow-brand-900/10 ring-1 ring-slate-900/5 md:p-6">
        <div className="grid gap-4 md:grid-cols-4">
          {[
            ["Orders today", "128", "bag"],
            ["Repeat customers", "64%", "users"],
            ["Points redeemed", "2,340", "gift"],
            ["Rating", "4.8 ★", "star"],
          ].map(([l, v, i]) => (
            <div key={l} className="rounded-2xl bg-slate-50 p-4 text-left ring-1 ring-slate-900/5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                {l}
                <Icon name={i as IconName} className="h-4 w-4 text-brand-500" />
              </div>
              <div className="mt-1 text-2xl font-bold tracking-tight">{v}</div>
            </div>
          ))}
        </div>
        <div className="mt-4 grid gap-4 md:grid-cols-3">
          <div className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-900/5 md:col-span-2">
            <div className="text-left text-xs font-medium text-slate-500">Sales, last 7 days</div>
            <div className="mt-4 flex h-28 items-end gap-3">
              {bars.map((h, i) => (
                <div key={i} className="bg-brand-gradient flex-1 rounded-t-lg opacity-90" style={{ height: `${h}%` }} />
              ))}
            </div>
          </div>
          <div className="space-y-2 rounded-2xl bg-slate-50 p-4 text-left text-sm ring-1 ring-slate-900/5">
            <div className="text-xs font-medium text-slate-500">New review</div>
            <div className="text-amber-500">★★★★★</div>
            <p className="text-slate-700">&ldquo;Best latte in town and the rewards are great.&rdquo;</p>
            <div className="rounded-xl bg-white p-2 text-xs text-slate-600 ring-1 ring-brand-200">
              <span className="font-semibold text-brand-700">AI draft:</span> Thank you so much! Your next latte is on us…
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function Home() {
  return (
    <div className="overflow-hidden bg-white">
      <HubBar />
      <header className="mx-auto flex max-w-6xl items-center justify-between p-5">
        <Logo />
        <nav className="flex items-center gap-2 text-sm">
          <Link
            href="/scanner"
            className="hidden items-center gap-1.5 rounded-xl px-3 py-2 font-medium text-slate-600 hover:bg-slate-100 sm:inline-flex"
          >
            <Icon name="scan" className="h-4 w-4" /> Staff scanner
          </Link>
          <Link href="/login" className="rounded-xl px-3 py-2 font-medium text-slate-600 hover:bg-slate-100">
            Log in
          </Link>
          <Link href="/signup" className="rounded-xl bg-slate-900 px-4 py-2 font-semibold text-white hover:bg-slate-800">
            Get started
          </Link>
        </nav>
      </header>

      <section className="bg-dots relative px-5 pt-16 pb-24 text-center md:pt-24">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1 text-sm font-medium text-brand-700 ring-1 ring-brand-200">
          <Icon name="sparkle" className="h-4 w-4" /> Ordering, loyalty, CRM and AI reviews
        </span>
        <h1 className="mx-auto mt-6 max-w-4xl text-4xl font-bold tracking-tight text-slate-900 md:text-6xl">
          Run your whole business from <span className="text-brand-gradient">one place</span>
        </h1>
        <p className="mx-auto mt-6 max-w-2xl text-lg text-slate-600">
          For restaurants, cafés and franchises. Stop paying for five tools that don&apos;t talk to each other.
        </p>
        <div className="mt-9 flex flex-wrap justify-center gap-3">
          <Link
            href="/signup"
            className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-6 py-3 font-semibold text-white shadow-lg shadow-brand-600/30 hover:bg-brand-700"
          >
            Start free <Icon name="arrowRight" className="h-4 w-4" />
          </Link>
          <Link href="/login" className="rounded-xl bg-white px-6 py-3 font-semibold text-slate-700 shadow-sm ring-1 ring-slate-300 hover:bg-slate-50">
            Log in
          </Link>
        </div>
        <Preview />
      </section>

      <section className="border-t border-slate-100 bg-slate-50 py-20">
        <div className="mx-auto max-w-6xl px-5">
          <h2 className="text-center text-3xl font-bold tracking-tight">Everything in one login</h2>
          <p className="mx-auto mt-3 max-w-xl text-center text-slate-600">Every feature shares one customer list, so nothing falls through the cracks.</p>
          <div className="mt-12 grid gap-5 md:grid-cols-3">
            {FEATURES.map((f) => (
              <div key={f.title} className="rounded-2xl bg-white p-6 shadow-card ring-1 ring-slate-900/5 transition hover:-translate-y-0.5 hover:shadow-lift">
                <span className="grid h-11 w-11 place-items-center rounded-xl bg-brand-50 text-brand-600">
                  <Icon name={f.icon} />
                </span>
                <h3 className="mt-4 font-semibold">{f.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{f.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <footer className="flex justify-center gap-6 py-10 text-sm text-slate-400">
        <span>© LoyaltyGeeks</span>
        <Link href="/privacy">Privacy</Link>
        <Link href="/terms">Terms</Link>
        <Link href="/support">Support</Link>
      </footer>
    </div>
  );
}
