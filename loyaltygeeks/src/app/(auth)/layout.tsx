import Link from "next/link";
import { Icon, Logo, type IconName } from "@/components/icons";
import { HubBar } from "@/components/hub-bar";
import { isScannerApp } from "@/lib/scanner-app";

const POINTS: { icon: IconName; title: string; body: string }[] = [
  {
    icon: "bag",
    title: "Online ordering",
    body: "A pickup page for every location, live order board for staff.",
  },
  {
    icon: "gift",
    title: "Loyalty that works everywhere",
    body: "Points earned online and at the counter, across all stores.",
  },
  {
    icon: "sparkle",
    title: "AI review replies",
    body: "On-brand replies drafted for every review in seconds.",
  },
  {
    icon: "zap",
    title: "Automations",
    body: "Win back regulars and send birthday treats on autopilot.",
  },
];

export default async function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const app = await isScannerApp();
  return (
    <div className="flex min-h-screen flex-col pt-[env(safe-area-inset-top)]">
      {!app && <HubBar />}
      <div className="grid flex-1 lg:grid-cols-[1fr_1.1fr]">
        <div className="bg-brand-gradient relative hidden overflow-hidden p-12 text-white lg:flex lg:flex-col">
          <div className="absolute -top-24 -right-24 h-80 w-80 rounded-full bg-white/10 blur-2xl" />
          <div className="absolute -bottom-32 -left-16 h-96 w-96 rounded-full bg-fuchsia-300/20 blur-3xl" />
          <Link href="/" className="relative">
            <Logo dark size="lg" />
          </Link>
          <div className="relative mt-auto mb-auto max-w-md">
            <h2 className="text-4xl font-bold leading-tight tracking-tight">
              Everything your shop needs to keep customers coming back.
            </h2>
            <ul className="mt-10 space-y-5">
              {POINTS.map((p) => (
                <li key={p.title} className="flex gap-4">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/15 ring-1 ring-white/20">
                    <Icon name={p.icon} />
                  </span>
                  <div>
                    <div className="font-semibold">{p.title}</div>
                    <div className="text-sm text-white/75">{p.body}</div>
                  </div>
                </li>
              ))}
            </ul>
          </div>
          <p className="relative text-sm text-white/60">
            For cafés, restaurants, salons and franchises.
          </p>
        </div>
        <div className="bg-dots flex flex-col items-center justify-center p-6">
          {app ? (
            <Logo size="lg" className="mb-8 lg:hidden" />
          ) : (
            <Link href="/" className="mb-8 lg:hidden">
              <Logo size="lg" />
            </Link>
          )}
          <div className="w-full max-w-md rounded-3xl bg-white p-7 shadow-card ring-1 ring-slate-900/5 md:p-9">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
