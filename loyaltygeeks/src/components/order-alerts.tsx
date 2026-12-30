"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { OrderChime } from "@/lib/order-chime";
import { askToNotify, connectPush, disconnectPush, sampleNotification, type PushState } from "@/lib/order-push-client";
import { Icon } from "./icons";
import { Button, ButtonLink, Card, cx, Select } from "./ui";

type Waiting = { id: string; number: number; location: string; total: string; delivery: boolean };
/** Kept on this device, per business. `muted` holds orders someone silenced without starting them. */
type Saved = { on: boolean; loc: string | null; muted: string[] };

const OFF: Saved = { on: false, loc: null, muted: [] };
const EVERY = 15_000;
const EVERY_HIDDEN = 60_000;

function load(key: string): Saved {
  try {
    return { ...OFF, ...JSON.parse(localStorage.getItem(key) ?? "{}") };
  } catch {
    return OFF;
  }
}

/**
 * Rings on any open dashboard page while an online order is waiting to be started, and signs this
 * device up for notifications for when the dashboard isn't on screen. Each device turns it on for
 * itself (Orders & POS), for one location or all of them. Render with key={orgId}.
 */
export function OrderAlerts({ orgId, locations, base }: { orgId: string; locations: { id: string; name: string }[]; base: string }) {
  const key = `lg_order_alerts:${orgId}`;
  const router = useRouter();
  const path = usePathname();
  const search = useSearchParams();
  const onOrders = path === "/dashboard/orders";

  const [saved, setSaved] = useState<Saved | null>(null); // null until read from this device
  const [orders, setOrders] = useState<Waiting[]>([]);
  const [canPlay, setCanPlay] = useState(true);
  const [push, setPush] = useState<PushState | null>(null);
  const [trouble, setTrouble] = useState<"offline" | "signed-out" | null>(null);
  const [busy, setBusy] = useState(false);
  const chime = useRef<OrderChime | null>(null);

  // A saved location that was closed since, or that this person can't see, means all of theirs.
  const loc = locations.length > 1 && locations.some((l) => l.id === saved?.loc) ? saved!.loc : null;
  const on = !!saved?.on;
  const ringing = on ? orders.filter((o) => !saved!.muted.includes(o.id)) : [];
  const isRinging = ringing.length > 0;

  const save = useCallback(
    (change: Partial<Saved>) => {
      const next = { ...load(key), ...change };
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {} // private browsing: works until the page closes
      setSaved(next);
    },
    [key],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- only the browser knows this device's choice
    setSaved(load(key));
    const other = (e: StorageEvent) => e.key === key && setSaved(load(key)); // muted or turned off in another tab
    window.addEventListener("storage", other);
    return () => window.removeEventListener("storage", other);
  }, [key]);

  // ---- Looking for orders ----
  const state = useRef({ onOrders, isRinging, push });
  useEffect(() => {
    state.current = { onOrders, isRinging, push };
  });
  const seen = useRef<Set<string>>(new Set());
  const lookNow = useRef<() => void>(() => {});

  useEffect(() => {
    if (!on) return;
    let stopped = false;
    let last = 0;
    let turn = 0;
    let fails = 0;
    const look = async () => {
      last = Date.now();
      const mine = ++turn;
      try {
        const res = await fetch(`${base}/api/orders/waiting?org=${orgId}${loc ? `&loc=${loc}` : ""}`, { signal: AbortSignal.timeout(12_000) });
        if (stopped || mine !== turn) return;
        if (res.status === 404) {
          setOrders([]);
          return setTrouble("signed-out");
        }
        if (!res.ok) throw new Error(String(res.status));
        const list = ((await res.json()) as { orders: Waiting[] }).orders;
        if (stopped || mine !== turn) return;
        fails = 0;
        setTrouble(null);
        setOrders(list);
        const fresh = list.some((o) => !seen.current.has(o.id));
        seen.current = new Set(list.map((o) => o.id));
        // Show it on the board with the first ring, unless a button is working (see AutoRefresh).
        if (fresh && state.current.onOrders && !document.querySelector("[data-pending]")) router.refresh();
      } catch {
        if (!stopped && mine === turn && ++fails >= 3) setTrouble("offline");
      }
    };
    const tick = () => {
      const s = state.current;
      if (document.hidden && !s.isRinging) {
        if (s.push === "on") return; // the notification wakes this page up
        if (Date.now() - last < EVERY_HIDDEN - 1000) return;
      }
      void look();
    };
    const back = () => !document.hidden && void look();
    const pushed = (e: MessageEvent) => e.data === "lg-new-order" && void look();
    lookNow.current = () => void look();
    void look();
    const t = setInterval(tick, EVERY);
    document.addEventListener("visibilitychange", back);
    window.addEventListener("online", back);
    navigator.serviceWorker?.addEventListener("message", pushed);
    return () => {
      stopped = true;
      lookNow.current = () => {};
      clearInterval(t);
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("online", back);
      navigator.serviceWorker?.removeEventListener("message", pushed);
    };
  }, [on, loc, orgId, base, router]);

  // Pressing "Start preparing" comes back to this page with a message in the address: stop ringing now, not at the next look.
  useEffect(() => lookNow.current(), [path, search]);

  // ---- Sound ----
  useEffect(() => {
    if (!on) return;
    const c = (chime.current ??= new OrderChime());
    // After a reload the browser stays silent until the page is pressed once.
    const wake = () => void c.unlock().then(setCanPlay);
    wake();
    window.addEventListener("pointerdown", wake);
    window.addEventListener("keydown", wake);
    document.addEventListener("visibilitychange", wake);
    return () => {
      window.removeEventListener("pointerdown", wake);
      window.removeEventListener("keydown", wake);
      document.removeEventListener("visibilitychange", wake);
      c.close();
      chime.current = null;
    };
  }, [on]);

  useEffect(() => {
    if (isRinging && canPlay) chime.current?.start();
    else chime.current?.stop();
  }, [isRinging, canPlay]);

  // ---- Notifications ----
  useEffect(() => {
    if (!on) return;
    let gone = false;
    void connectPush(base, orgId, loc).then((p) => !gone && setPush(p));
    return () => {
      gone = true;
    };
  }, [on, loc, orgId, base]);

  // ---- A tablet on the Orders page stays awake ----
  useEffect(() => {
    if (!on || !onOrders || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let done = false;
    const hold = async () => {
      if (document.hidden) return;
      const l = await navigator.wakeLock.request("screen").catch(() => null); // refused on low battery
      if (done) void l?.release();
      else lock = l;
    };
    void hold();
    document.addEventListener("visibilitychange", hold);
    return () => {
      done = true;
      document.removeEventListener("visibilitychange", hold);
      void lock?.release();
    };
  }, [on, onOrders]);

  async function turnOn() {
    setBusy(true);
    const c = (chime.current ??= new OrderChime());
    const heard = c.unlock();
    await askToNotify();
    setCanPlay(await heard);
    c.start(false);
    setPush(null);
    save({ on: true });
    setBusy(false);
  }

  function test() {
    chime.current?.start(false);
    void sampleNotification(base).catch(() => {});
  }

  async function turnOff() {
    save({ on: false, muted: [] });
    setOrders([]);
    setTrouble(null);
    await disconnectPush(base).catch(() => {});
  }

  if (!saved) return null;

  const picker = locations.length > 1 && (
    <div className="w-44">
      <Select aria-label="Alert me for" value={loc ?? ""} onChange={(e) => save({ loc: e.target.value || null })}>
        <option value="">All locations</option>
        {locations.map((l) => (
          <option key={l.id} value={l.id}>
            {l.name}
          </option>
        ))}
      </Select>
    </div>
  );
  const problem =
    trouble === "signed-out"
      ? "You're signed out, so new orders won't ring here. Reload the page and sign in."
      : trouble === "offline"
        ? "Can't reach LoyaltyGeeks. New orders won't ring until the internet is back."
        : !canPlay
          ? "Press anywhere on this page to turn the sound back on."
          : null;

  return (
    <>
      {onOrders && !on && (
        <Card className="mb-6">
          <div className="flex flex-wrap items-center gap-4">
            <Icon name="bell" className="h-6 w-6 text-[#a87932]" />
            <div className="min-w-52 flex-1">
              <h2 className="text-xl">Hear every new online order</h2>
              <p className="mt-1 text-sm text-slate-600">
                This device rings until someone starts the order. Allow notifications too, and it tells you when this page isn&apos;t on screen.
              </p>
            </div>
            {picker}
            <Button type="button" onClick={turnOn} disabled={busy}>
              Turn on order alerts
            </Button>
          </div>
        </Card>
      )}

      {onOrders && on && (
        <div className="mb-6 rounded-2xl bg-white px-5 py-3 text-sm shadow-card ring-1 ring-slate-900/5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <Icon name="bell" className="h-5 w-5 text-[#a87932]" />
            <span className="font-medium">Order alerts are on for this device</span>
            {picker}
            <span className="ml-auto flex gap-2">
              <Button type="button" variant="secondary" onClick={test} disabled={isRinging}>
                Test alert
              </Button>
              <Button type="button" variant="ghost" onClick={turnOff}>
                Turn off
              </Button>
            </span>
          </div>
          {push !== null && push !== "on" && (
            <p className="mt-2 text-slate-600">
              {push === "blocked"
                ? "Notifications are blocked in this browser, so keep this page open to hear orders. You can allow them in the browser's settings for this site."
                : "This browser can't show notifications right now, so keep this page open to hear orders."}
            </p>
          )}
        </div>
      )}

      {on && (problem || isRinging) && (
        <div
          role="alert"
          className={cx(
            "fixed inset-x-4 bottom-4 z-40 mx-auto max-w-md rounded-2xl p-4 shadow-xl",
            isRinging ? "bg-plum text-white" : "bg-amber-50 text-amber-900 ring-1 ring-amber-300",
          )}
        >
          {isRinging && (
            <>
              <div className="flex items-center gap-2 text-lg font-semibold">
                <Icon name="bell" className="h-5 w-5 text-gold" />
                {ringing.length === 1 ? `New online order #${ringing[0].number}` : `${ringing.length} new online orders`}
              </div>
              <ul className="mt-1 text-sm text-[#dccbe1]">
                {ringing.slice(0, 3).map((o) => (
                  <li key={o.id}>
                    {ringing.length > 1 && `#${o.number} · `}
                    {o.location} · {o.delivery ? "Delivery" : "Pickup"} · {o.total}
                  </li>
                ))}
              </ul>
              <div className="mt-3 flex gap-2">
                {!onOrders && <ButtonLink href="/dashboard/orders" variant="secondary">See the order</ButtonLink>}
                <Button type="button" variant="secondary" onClick={() => save({ muted: orders.map((o) => o.id) })}>
                  Stop the sound
                </Button>
              </div>
            </>
          )}
          {problem && <p className={cx("text-sm", isRinging && "mt-3 text-gold")}>{problem}</p>}
        </div>
      )}
    </>
  );
}
