import Link from "next/link";

const FEATURES = [
  { title: "Online ordering", body: "A pickup ordering page for every location, with a live order board for your staff." },
  { title: "Loyalty points", body: "Customers earn the same points online and at the counter, at any of your locations." },
  { title: "One customer list", body: "Every order, visit, point and review lands on one profile. Build segments in a click." },
  { title: "AI review replies", body: "Ask happy customers for reviews and get on-brand replies drafted for every review." },
  { title: "Automations", body: "Win back lapsed regulars and send birthday treats on autopilot." },
  { title: "Multi-location & franchise", body: "Run many stores under one brand and give each franchisee their own login." },
];

export default function Home() {
  return (
    <div className="bg-white">
      <header className="mx-auto flex max-w-6xl items-center justify-between p-5">
        <span className="text-xl font-bold">
          Loyalty<span className="text-indigo-600">Geeks</span>
        </span>
        <nav className="flex gap-3 text-sm">
          <Link href="/login" className="rounded-lg px-3 py-2 text-slate-600 hover:bg-slate-100">
            Log in
          </Link>
          <Link href="/signup" className="rounded-lg bg-indigo-600 px-3 py-2 font-medium text-white hover:bg-indigo-700">
            Get started
          </Link>
        </nav>
      </header>
      <section className="mx-auto max-w-4xl px-5 py-20 text-center">
        <h1 className="text-4xl font-bold tracking-tight md:text-6xl">
          Run your whole business from <span className="text-indigo-600">one place</span>
        </h1>
        <p className="mx-auto mt-5 max-w-2xl text-lg text-slate-600">
          Online ordering, loyalty points, CRM and AI-powered reviews for restaurants, cafés and franchises. Stop paying for five
          tools that don&apos;t talk to each other.
        </p>
        <div className="mt-8 flex justify-center gap-3">
          <Link href="/signup" className="rounded-lg bg-indigo-600 px-5 py-3 font-medium text-white hover:bg-indigo-700">
            Start free
          </Link>
          <Link href="/login" className="rounded-lg border border-slate-300 px-5 py-3 font-medium text-slate-700 hover:bg-slate-50">
            Log in
          </Link>
        </div>
      </section>
      <section className="bg-slate-50 py-16">
        <div className="mx-auto grid max-w-6xl gap-5 px-5 md:grid-cols-3">
          {FEATURES.map((f) => (
            <div key={f.title} className="rounded-xl border border-slate-200 bg-white p-6">
              <h3 className="font-semibold">{f.title}</h3>
              <p className="mt-2 text-sm text-slate-600">{f.body}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
