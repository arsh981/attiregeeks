import Link from "next/link";
import { Icon, type IconName } from "./icons";

/** Shared building blocks so every admin page looks the same. Server-safe (no "use client"). */

export function PageHeader({ title, description, actions, back }: { title: string; description?: React.ReactNode; actions?: React.ReactNode; back?: { href: string; label: string } }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {back && (
          <Link href={back.href} className="mb-1 inline-block text-sm text-neutral-500 hover:text-ink">
            ← {back.label}
          </Link>
        )}
        <h1 className="text-2xl font-bold tracking-tight text-ink">{title}</h1>
        {description && <p className="mt-1 max-w-3xl text-sm text-neutral-600">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function Card({ title, description, actions, children, className = "", padded = true }: { title?: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode; children?: React.ReactNode; className?: string; padded?: boolean }) {
  return (
    <section className={`rounded-2xl border border-black/[0.06] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)] ${className}`}>
      {(title || actions) && (
        <div className={`flex flex-wrap items-start justify-between gap-3 ${padded ? "px-5 pt-5" : "border-b border-black/[0.06] px-5 py-4"}`}>
          <div>
            {title && <h2 className="font-semibold text-ink">{title}</h2>}
            {description && <p className="mt-1 text-sm text-neutral-600">{description}</p>}
          </div>
          {actions}
        </div>
      )}
      <div className={padded ? "p-5" : ""}>{children}</div>
    </section>
  );
}

const TONES = {
  neutral: "bg-neutral-100 text-neutral-700 ring-neutral-200",
  green: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  amber: "bg-amber-50 text-amber-800 ring-amber-200",
  red: "bg-red-50 text-red-700 ring-red-200",
  blue: "bg-sky-50 text-sky-700 ring-sky-200",
  violet: "bg-violet-50 text-violet-700 ring-violet-200",
} as const;
export type Tone = keyof typeof TONES;

export function Badge({ tone = "neutral", children }: { tone?: Tone; children: React.ReactNode }) {
  return <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${TONES[tone]}`}>{children}</span>;
}

const FULFILMENT_TONES: Record<string, Tone> = { pending: "amber", submitted: "blue", on_hold: "red", failed: "red", shipped: "green", canceled: "neutral" };
const FULFILMENT_WORDS: Record<string, string> = { pending: "pending", submitted: "in production", on_hold: "on hold", failed: "failed", shipped: "shipped", canceled: "canceled" };

/** "Printful: in production", "By hand: pending", … */
export function FulfilmentBadge({ kind, status }: { kind: string; status: string }) {
  return (
    <Badge tone={FULFILMENT_TONES[status] ?? "neutral"}>
      {kind === "manual" ? "By hand" : "Printful"}: {FULFILMENT_WORDS[status] ?? status.replace("_", " ")}
    </Badge>
  );
}

export function StatCard({ label, value, sub, change, icon, href }: { label: string; value: React.ReactNode; sub?: React.ReactNode; change?: number | null; icon?: IconName; href?: string }) {
  const body = (
    <div className="flex h-full flex-col rounded-2xl border border-black/[0.06] bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition hover:border-black/15">
      <div className="flex items-center justify-between text-sm text-neutral-500">
        <span>{label}</span>
        {icon && (
          <span className="grid size-8 place-items-center rounded-lg bg-neutral-100 text-neutral-600">
            <Icon name={icon} className="size-4" />
          </span>
        )}
      </div>
      <div className="mt-2 text-2xl font-bold tracking-tight text-ink tabular-nums">{value}</div>
      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-neutral-500">
        {change !== undefined && change !== null && (
          <span className={`inline-flex items-center gap-0.5 font-semibold ${change >= 0 ? "text-emerald-700" : "text-red-700"}`}>
            <Icon name={change >= 0 ? "arrowUp" : "arrowDown"} className="size-3" />
            {Math.abs(change)}%
          </span>
        )}
        {sub}
      </div>
    </div>
  );
  return href ? (
    <Link href={href} className="block">
      {body}
    </Link>
  ) : (
    body
  );
}

export function EmptyState({ icon = "check", title, children }: { icon?: IconName; title: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      <span className="grid size-12 place-items-center rounded-full bg-neutral-100 text-neutral-500">
        <Icon name={icon} className="size-6" />
      </span>
      <p className="mt-3 font-semibold text-ink">{title}</p>
      {children && <p className="mt-1 max-w-sm text-sm text-neutral-500">{children}</p>}
    </div>
  );
}

/** A row of pill links, e.g. order status tabs. */
export function Tabs({ items, active }: { items: { key: string; label: string; href: string; count?: number }[]; active: string }) {
  return (
    <nav className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
      {items.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          className={`inline-flex shrink-0 items-center gap-2 rounded-full px-3.5 py-1.5 text-sm font-medium transition ${t.key === active ? "bg-ink text-white" : "text-neutral-600 hover:bg-neutral-100 hover:text-ink"}`}
        >
          {t.label}
          {!!t.count && <span className={`rounded-full px-1.5 text-xs font-semibold ${t.key === active ? "bg-white/20" : "bg-accent-400 text-ink"}`}>{t.count}</span>}
        </Link>
      ))}
    </nav>
  );
}

export const tableClass = "w-full text-left text-sm";
export const theadClass = "bg-neutral-50 text-xs font-medium uppercase tracking-wide text-neutral-500";
export const buttonClass = "inline-flex items-center gap-2 rounded-full bg-ink px-4 py-2 text-sm font-semibold text-white transition hover:bg-black/80 disabled:opacity-60";
export const secondaryButtonClass = "inline-flex items-center gap-2 rounded-full border border-black/15 bg-white px-4 py-2 text-sm font-semibold text-ink transition hover:bg-neutral-50";

/** Square product photo, or a grey box when there's none. */
export function Thumb({ src, size = "size-10" }: { src?: string | null; size?: string }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element -- photos come from Printful/R2, already sized
    <img src={src} alt="" loading="lazy" className={`${size} shrink-0 rounded-lg bg-neutral-100 object-cover`} />
  ) : (
    <span className={`${size} shrink-0 rounded-lg bg-neutral-100`} />
  );
}
