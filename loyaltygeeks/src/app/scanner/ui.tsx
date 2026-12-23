"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { Icon, type IconName } from "@/components/icons";
import { cx } from "@/components/ui";
import { currencySymbol, formatMoney } from "@/lib/loyalty";
import { buzz } from "./native";
import { basePath, enqueue, listQueue, onQueueChange, removeQueued, setPlace, syncQueue, type QueuedScan } from "./offline";

// ---------- Connection ----------

function subscribeOnline(fn: () => void) {
  window.addEventListener("online", fn);
  window.addEventListener("offline", fn);
  return () => {
    window.removeEventListener("online", fn);
    window.removeEventListener("offline", fn);
  };
}

/** true while the phone has a connection (always true during server render). */
export function useOnline() {
  return useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );
}

function useQueue() {
  const [items, setItems] = useState<QueuedScan[]>([]);
  useEffect(() => {
    let live = true;
    const load = () => void listQueue().then((q) => live && setItems(q)).catch(() => {});
    load();
    const off = onQueueChange(load);
    return () => {
      live = false;
      off();
    };
  }, []);
  return items;
}

/**
 * Online/offline pill and the "waiting to sync" queue. Also installs the scanner's service
 * worker and sends queued scans whenever the connection comes back.
 */
export function SyncStatus({ currency, orgId, locationId }: { currency?: string; orgId: string; locationId: string }) {
  const online = useOnline();
  const queue = useQueue();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => setPlace({ orgId, locationId, currency }), [orgId, locationId, currency]);

  // Again after a switch, so the page kept for offline use is the current business's.
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      const base = basePath();
      navigator.serviceWorker
        .register(`${base}/scanner/sw.js`, { scope: `${base}/scanner` })
        .then(() => precache(base))
        .catch(() => {});
    }
  }, [orgId, locationId]);

  useEffect(() => {
    if (!online) return;
    const run = async () => {
      setBusy(true);
      const r = await syncQueue().catch(() => ({ sent: 0, failed: 0 }));
      setBusy(false);
      if (r.sent) {
        buzz();
        router.refresh();
      }
    };
    void run();
    const t = setInterval(run, 30_000);
    return () => clearInterval(t);
  }, [online, router]);

  const waiting = queue.filter((q) => !q.error).length;
  const failed = queue.length - waiting;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cx(
          "flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 transition",
          !online
            ? "bg-amber-400/15 text-amber-200 ring-amber-300/30"
            : failed
              ? "bg-red-500/15 text-red-200 ring-red-400/30"
              : "bg-emerald-400/10 text-emerald-200 ring-emerald-300/20",
        )}
        aria-label="Connection and sync status"
      >
        <span className={cx("h-1.5 w-1.5 rounded-full", !online ? "bg-amber-300" : failed ? "bg-red-400" : "bg-emerald-400", busy && "animate-pulse")} />
        {!online ? "Offline" : "Online"}
        {queue.length > 0 && <span className="rounded-full bg-white/15 px-1.5 tabular-nums">{queue.length}</span>}
      </button>
      {open && (
        <Sheet onClose={() => setOpen(false)} title={online ? "Connected" : "Offline mode"}>
          <p className="text-sm text-white/60">
            {online
              ? "Scans go straight to your account."
              : "No connection. You can still scan cards and add purchases or check-ins. They're saved on this phone and sync by themselves when wifi is back."}
          </p>
          {queue.length === 0 ? (
            <div className="mt-5 rounded-2xl bg-white/5 p-4 text-center text-sm text-white/50 ring-1 ring-white/10">Nothing waiting to sync</div>
          ) : (
            <ul className="mt-5 space-y-2">
              {queue.map((q) => (
                <li key={q.clientRef} className="flex items-center gap-3 rounded-2xl bg-white/5 p-3 ring-1 ring-white/10">
                  <span className={cx("grid h-9 w-9 shrink-0 place-items-center rounded-xl", q.error ? "bg-red-500/20 text-red-200" : "bg-white/10")}>
                    <Icon name={q.kind === "visit" ? "tap" : "receipt"} className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">
                      {q.kind === "visit" ? "Visit check-in" : `Purchase ${money(q.amountCents ?? 0, q.currency ?? currency)}`} · {q.label ?? "Card"}
                    </div>
                    <div className={cx("truncate text-xs", q.error ? "text-red-300" : "text-white/50")}>
                      {q.error ?? `Saved ${new Date(q.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}${q.receipt ? " · receipt photo" : ""}`}
                    </div>
                  </div>
                  {q.error && (
                    <button type="button" onClick={() => void removeQueued(q.clientRef)} className="rounded-lg px-2 py-1 text-xs text-white/60 ring-1 ring-white/15">
                      Dismiss
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {online && waiting > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                void syncQueue().then(() => router.refresh()).catch(() => {}).finally(() => setBusy(false));
              }}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl bg-white py-3 text-sm font-semibold text-slate-900"
            >
              {busy ? <Spinner /> : <Icon name="refresh" className="h-4 w-4" />} {busy ? "Syncing…" : "Sync now"}
            </button>
          )}
        </Sheet>
      )}
    </>
  );
}

/** Log out, unless scans are still waiting to sync: they'd be sent under the next person's name. */
export function LogoutButton({ action, name }: { action: () => Promise<void>; name: string }) {
  const waiting = useQueue().filter((q) => !q.error).length;
  return (
    <form action={action} className="space-y-2">
      <SubmitButton variant="glass" icon="logout" disabled={waiting > 0}>
        Log out {name.split(" ")[0]}
      </SubmitButton>
      {waiting > 0 && (
        <p className="text-center text-xs text-amber-200">
          {waiting} scan{waiting === 1 ? " is" : "s are"} waiting to sync. Reconnect first, then log out.
        </p>
      )}
    </form>
  );
}

/** Must match CACHE in the service worker (sw.js route). */
const SW_CACHE = "lg-scanner-v1";

/**
 * Save this page's scripts and styles for offline use. The service worker only sees requests
 * made after it takes over, so the very first visit would otherwise leave nothing cached.
 */
async function precache(base: string) {
  if (!("caches" in window)) return;
  const cache = await caches.open(SW_CACHE);
  const urls = new Set<string>();
  const add = (u: string) => u.includes("/_next/static/") && urls.add(new URL(u, location.href).href);
  for (const e of performance.getEntriesByType("resource")) add(e.name);
  document.querySelectorAll<HTMLScriptElement>("script[src]").forEach((s) => add(s.src));
  document.querySelectorAll<HTMLLinkElement>("link[href]").forEach((l) => add(l.href));
  // The scanner home is what opens offline, so keep a fresh copy and everything it loads.
  const res = await fetch(`${base}/scanner`, { credentials: "same-origin" }).catch(() => null);
  if (res?.ok && !res.redirected) {
    const html = await res.text();
    await cache.put(`${base}/scanner`, new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } }));
    for (const m of html.matchAll(/["'(]([^"'()\s]*\/_next\/static\/[^"'()\s\\]+)/g)) add(m[1]!);
  }
  await Promise.all(
    [...urls].map(async (u) => {
      if (!(await cache.match(u))) await cache.add(u).catch(() => {});
    }),
  );
}

// ---------- Building blocks ----------

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center" role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" aria-label="Close" onClick={onClose} className="animate-fade-in absolute inset-0 bg-black/60 backdrop-blur-sm" />
      <div className="animate-sheet-up relative max-h-[85dvh] w-full max-w-md overflow-y-auto rounded-t-[28px] bg-slate-900 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] ring-1 ring-white/10">
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-white/20" />
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button type="button" onClick={onClose} className="rounded-full p-1.5 text-white/60 hover:bg-white/10" aria-label="Close">
            <Icon name="x" className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

const tone = {
  brand: "bg-brand-gradient text-white shadow-lg shadow-fuchsia-900/30",
  white: "bg-white text-slate-900",
  glass: "bg-white/10 text-white ring-1 ring-white/10",
  green: "bg-emerald-500 text-white shadow-lg shadow-emerald-900/30",
};

/** Big tappable submit button with a spinner while the action runs. */
export function SubmitButton({
  children,
  variant = "brand",
  className,
  disabled,
  icon,
}: {
  children: ReactNode;
  variant?: keyof typeof tone;
  className?: string;
  disabled?: boolean;
  icon?: IconName;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      disabled={disabled || pending}
      className={cx(
        "flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3.5 text-[15px] font-semibold transition active:scale-[0.98] disabled:opacity-40",
        tone[variant],
        className,
      )}
    >
      {pending ? <Spinner /> : icon && <Icon name={icon} className="h-[18px] w-[18px]" />}
      {children}
    </button>
  );
}

export function Spinner({ className = "h-4 w-4" }: { className?: string }) {
  return <span className={cx("inline-block animate-spin rounded-full border-2 border-current border-r-transparent", className)} />;
}

type ToastProps = { msg?: string; error?: string; id?: string };

/** Success / error banner that slides in, buzzes the phone and fades out. A new `id` shows it again. */
export function Toast(p: ToastProps) {
  return <ToastOnce key={p.id ?? p.error ?? p.msg} {...p} />;
}

function ToastOnce({ msg, error }: ToastProps) {
  const [show, setShow] = useState(true);
  const text = error ?? msg;
  useEffect(() => {
    if (!text) return;
    buzz(error ? "error" : "success");
    const t = setTimeout(() => setShow(false), error ? 6000 : 3500);
    return () => clearTimeout(t);
  }, [text, error]);
  if (!text || !show) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[max(0.75rem,env(safe-area-inset-top))] z-40 flex justify-center px-4">
      <div
        role={error ? "alert" : "status"}
        className={cx(
          "animate-toast pointer-events-auto flex max-w-md items-center gap-3 rounded-2xl px-4 py-3 text-sm font-medium shadow-2xl ring-1 backdrop-blur-xl",
          error ? "bg-red-950/90 text-red-100 ring-red-400/30" : "bg-emerald-950/90 text-emerald-50 ring-emerald-400/30",
        )}
        onClick={() => setShow(false)}
      >
        <span className={cx("grid h-7 w-7 shrink-0 place-items-center rounded-full", error ? "bg-red-500/30" : "bg-emerald-400/30")}>
          <Icon name={error ? "x" : "check"} className="h-4 w-4" />
        </span>
        {text}
      </div>
    </div>
  );
}

/** Segmented control that switches between panels without a page load. */
export function Panels({ tabs, initial, children }: { tabs: { key: string; label: string; icon: IconName }[]; initial?: string; children: Record<string, ReactNode> }) {
  const [active, setActive] = useState(initial && children[initial] ? initial : tabs[0]!.key);
  return (
    <div>
      <div className="grid gap-1 rounded-2xl bg-white/5 p-1 ring-1 ring-white/10" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setActive(t.key)}
            aria-pressed={active === t.key}
            className={cx(
              "flex flex-col items-center gap-1 rounded-xl px-1 py-2 text-[11px] font-semibold transition",
              active === t.key ? "bg-white text-slate-900 shadow" : "text-white/60 hover:text-white",
            )}
          >
            <Icon name={t.icon} className="h-[18px] w-[18px]" />
            {t.label}
          </button>
        ))}
      </div>
      <div key={active} className="animate-fade-in mt-3">
        {children[active]}
      </div>
    </div>
  );
}

// ---------- Receipt photo ----------

/** Downscale a photo on the phone so uploads stay small (about 100-250 KB). */
async function compress(file: File, max = 1280): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.7);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Camera button for the receipt; puts the photo in a hidden "receipt" field. */
export function ReceiptPhoto({ required, value, onChange }: { required?: boolean; value: string | null; onChange: (v: string | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div>
      <input type="hidden" name="receipt" value={value ?? ""} />
      <input
        ref={input}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          setBusy(true);
          try {
            onChange(await compress(f));
          } finally {
            setBusy(false);
          }
        }}
      />
      {value ? (
        <div className="flex items-center gap-3 rounded-2xl bg-white/5 p-2 ring-1 ring-emerald-400/30">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={value} alt="Receipt" className="h-14 w-14 rounded-xl object-cover" />
          <div className="flex-1 text-sm">
            <div className="font-medium text-emerald-200">Receipt attached</div>
            <div className="text-xs text-white/50">Saved with this points add</div>
          </div>
          <button type="button" onClick={() => input.current?.click()} className="rounded-lg px-2 py-1 text-xs text-white/70 ring-1 ring-white/15">
            Retake
          </button>
          <button type="button" onClick={() => onChange(null)} className="rounded-lg p-1 text-white/50" aria-label="Remove photo">
            <Icon name="x" className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => input.current?.click()}
          className={cx(
            "flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed px-4 py-3 text-sm font-medium transition",
            required ? "border-amber-300/50 text-amber-100" : "border-white/20 text-white/70",
          )}
        >
          {busy ? <Spinner /> : <Icon name="camera" className="h-[18px] w-[18px]" />}
          {required ? "Photo of receipt (required)" : "Add receipt photo"}
        </button>
      )}
    </div>
  );
}

// ---------- Points forms (work offline too) ----------

/** What the person has to add before a sale can earn points (scannerContext works it out). */
export type SaleProof = { receiptNo: boolean; photo: boolean; checkIns: boolean };

const hasDigit = (v: string) => /\d/.test(v);

function ReceiptNumber({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="block rounded-2xl bg-white/5 p-4 ring-1 ring-white/10 focus-within:ring-brand-400/60">
      <span className="text-xs font-medium tracking-wide text-white/50 uppercase">Receipt number</span>
      <input
        name="receiptNo"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete="off"
        autoCapitalize="characters"
        maxLength={40}
        placeholder="Printed on the receipt"
        className="mt-1 w-full bg-transparent text-xl font-semibold placeholder:text-white/20 focus:outline-none"
      />
      <span className="mt-1 block text-xs text-white/50">Each receipt gives points once.</span>
    </label>
  );
}

type PointsRules = { pointsPerDollar: number; bonusPct: number; currency?: string };

function pointsFor(amount: string, r: PointsRules) {
  const cents = Math.round(Number(amount.replace(/[$₹,\s]/g, "")) * 100);
  if (!Number.isFinite(cents) || cents <= 0) return 0;
  const base = Math.floor((cents * r.pointsPerDollar) / 100);
  return r.bonusPct > 0 ? Math.floor((base * (100 + r.bonusPct)) / 100) : base;
}

/** When the phone is offline, save the scan for later instead of submitting. Returns true if it queued. */
async function queueIfOffline(e: FormEvent<HTMLFormElement>, scan: Omit<QueuedScan, "clientRef" | "at">) {
  if (navigator.onLine) return false;
  e.preventDefault();
  await enqueue(scan);
  buzz("success");
  return true;
}

export function PurchaseForm({
  action,
  customerId,
  label,
  rules,
  requireReceipt,
  requireReceiptNo,
  clientRef,
}: {
  action: (fd: FormData) => Promise<void>;
  customerId: string;
  label: string;
  rules: PointsRules;
  requireReceipt: boolean;
  requireReceiptNo: boolean;
  /** Fresh per page load, so a double tap only adds points once. */
  clientRef: string;
}) {
  const [amount, setAmount] = useState("");
  const [receipt, setReceipt] = useState<string | null>(null);
  const [receiptNo, setReceiptNo] = useState("");
  const [queued, setQueued] = useState<string | null>(null);
  const preview = pointsFor(amount, rules);
  const incomplete = (requireReceipt && !receipt) || (requireReceiptNo && !hasDigit(receiptNo));

  return (
    <form
      action={action}
      className="space-y-3"
      onSubmit={async (e) => {
        if (incomplete) {
          e.preventDefault();
          return;
        }
        const cents = Math.round(Number(amount.replace(/[$₹,\s]/g, "")) * 100);
        if (await queueIfOffline(e, { kind: "purchase", customerId, label, amountCents: cents, receipt, receiptNo: receiptNo || null })) {
          setQueued(`${money(cents, rules.currency)} saved offline. It'll sync when you're back online`);
          setAmount("");
          setReceipt(null);
          setReceiptNo("");
        }
      }}
    >
      <input type="hidden" name="id" value={customerId} />
      <input type="hidden" name="clientRef" value={clientRef} />
      <div className="rounded-2xl bg-white/5 p-4 ring-1 ring-white/10 focus-within:ring-brand-400/60">
        <label htmlFor="amount" className="text-xs font-medium tracking-wide text-white/50 uppercase">
          Purchase amount
        </label>
        <div className="mt-1 flex items-baseline gap-1">
          <span className="text-3xl font-semibold text-white/40">{currencySymbol(rules.currency)}</span>
          <input
            id="amount"
            name="amount"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            inputMode="decimal"
            autoComplete="off"
            required
            placeholder="0.00"
            className="w-full bg-transparent text-4xl font-semibold tabular-nums placeholder:text-white/20 focus:outline-none"
          />
        </div>
        <div className="mt-2 flex items-center justify-between text-xs">
          <span className="text-white/50">
            {rules.pointsPerDollar} pts per {currencySymbol(rules.currency)}1{rules.bonusPct > 0 && ` · +${rules.bonusPct}% tier bonus`}
          </span>
          <span className={cx("font-semibold tabular-nums transition", preview ? "text-brand-200" : "text-white/30")}>
            +{preview.toLocaleString("en-US")} pts
          </span>
        </div>
      </div>
      {requireReceiptNo && <ReceiptNumber value={receiptNo} onChange={setReceiptNo} />}
      <ReceiptPhoto required={requireReceipt} value={receipt} onChange={setReceipt} />
      {queued && <p className="rounded-2xl bg-amber-400/10 p-3 text-sm text-amber-100 ring-1 ring-amber-300/30">{queued}</p>}
      <SubmitButton icon="plus" disabled={!preview || incomplete}>
        Add {preview ? `${preview.toLocaleString("en-US")} points` : "points"}
      </SubmitButton>
    </form>
  );
}

export function CheckInForm({
  action,
  customerId,
  label,
  points,
  blockedReason,
  clientRef,
}: {
  action: (fd: FormData) => Promise<void>;
  customerId: string;
  label: string;
  points: number;
  blockedReason?: string | null;
  clientRef: string;
}) {
  const [queued, setQueued] = useState(false);
  return (
    <form
      action={action}
      onSubmit={async (e) => {
        if (await queueIfOffline(e, { kind: "visit", customerId, label })) setQueued(true);
      }}
      className="space-y-3"
    >
      <input type="hidden" name="id" value={customerId} />
      <input type="hidden" name="clientRef" value={clientRef} />
      <div className="rounded-2xl bg-white/5 p-5 text-center ring-1 ring-white/10">
        <div className="text-xs font-medium tracking-wide text-white/50 uppercase">One tap, no purchase needed</div>
        <div className="mt-1 text-4xl font-semibold tabular-nums">+{points.toLocaleString("en-US")}</div>
        <div className="text-sm text-white/60">points for this visit</div>
        {blockedReason && <div className="mt-3 rounded-xl bg-amber-400/10 px-3 py-2 text-xs text-amber-100">{blockedReason}</div>}
      </div>
      {queued ? (
        <p className="rounded-2xl bg-amber-400/10 p-3 text-sm text-amber-100 ring-1 ring-amber-300/30">Check-in saved offline. It&apos;ll sync when you&apos;re back online.</p>
      ) : (
        <SubmitButton icon="tap" variant="green" disabled={!!blockedReason}>
          Check in
        </SubmitButton>
      )}
    </form>
  );
}

/** Shown on the scanner home when a card is scanned with no connection. */
export function OfflineScan({ customerId, onDone, currency, proof }: { customerId: string; onDone: () => void; currency?: string; proof: SaleProof }) {
  const [amount, setAmount] = useState("");
  const [receipt, setReceipt] = useState<string | null>(null);
  const [receiptNo, setReceiptNo] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const label = `Card ${customerId.slice(0, 4).toUpperCase()}`;
  const cents = Math.round(Number(amount.replace(/[$₹,\s]/g, "")) * 100);

  const save = async (kind: "purchase" | "visit") => {
    await enqueue({ kind, customerId, label, amountCents: kind === "purchase" ? cents : undefined, receipt: kind === "purchase" ? receipt : null, receiptNo: (kind === "purchase" && receiptNo) || null });
    buzz("success");
    setDone(kind === "visit" ? "Check-in saved" : `${money(cents, currency)} purchase saved`);
  };

  return (
    <Sheet title={done ? "Saved on this phone" : `${label} · offline`} onClose={onDone}>
      {done ? (
        <div className="py-4 text-center">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-emerald-400/20 text-emerald-200">
            <Icon name="check" className="h-7 w-7" />
          </div>
          <p className="mt-3 font-medium">{done}</p>
          <p className="mt-1 text-sm text-white/60">Points land on the card once you&apos;re back online. If a manager has to OK the sale, after that.</p>
          <button type="button" onClick={onDone} className="mt-5 w-full rounded-2xl bg-white py-3 text-sm font-semibold text-slate-900">
            Scan next card
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-white/60">No connection, so the balance can&apos;t be shown. Points are added when the phone reconnects.</p>
          <div className="rounded-2xl bg-white/5 p-4 ring-1 ring-white/10">
            <label htmlFor="offline-amount" className="text-xs font-medium tracking-wide text-white/50 uppercase">
              Purchase amount
            </label>
            <div className="mt-1 flex items-baseline gap-1">
              <span className="text-2xl text-white/40">{currencySymbol(currency)}</span>
              <input
                id="offline-amount"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                inputMode="decimal"
                placeholder="0.00"
                className="w-full bg-transparent text-3xl font-semibold tabular-nums placeholder:text-white/20 focus:outline-none"
              />
            </div>
          </div>
          {proof.receiptNo && <ReceiptNumber value={receiptNo} onChange={setReceiptNo} />}
          <ReceiptPhoto required={proof.photo} value={receipt} onChange={setReceipt} />
          <button
            type="button"
            disabled={!(cents > 0) || (proof.photo && !receipt) || (proof.receiptNo && !hasDigit(receiptNo))}
            onClick={() => void save("purchase")}
            className="bg-brand-gradient w-full rounded-2xl py-3.5 text-[15px] font-semibold disabled:opacity-40"
          >
            Save purchase
          </button>
          {proof.checkIns && (
            <button type="button" onClick={() => void save("visit")} className="w-full rounded-2xl bg-white/10 py-3.5 text-[15px] font-semibold ring-1 ring-white/10">
              Save visit check-in
            </button>
          )}
        </div>
      )}
    </Sheet>
  );
}

const money = (cents: number, currency?: string) => formatMoney(cents, currency);
