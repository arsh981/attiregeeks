"use client";

/**
 * Offline queue for the staff scanner. When wifi drops, purchases and visit check-ins
 * are saved on the phone (IndexedDB) and sent to /api/scanner/sync when it's back.
 * Each one carries a random clientRef so a retry never counts twice.
 */

export type QueuedScan = {
  clientRef: string;
  kind: "purchase" | "visit";
  customerId: string;
  /** Card holder's name, if we knew it, for the pending list. */
  label?: string;
  amountCents?: number;
  receipt?: string | null;
  receiptNo?: string | null;
  at: string;
  /** Where it was scanned, so it counts there even if the phone has switched business or branch since. */
  orgId?: string;
  locationId?: string;
  currency?: string;
  /** Set when the server refused it (e.g. already checked in); staff can dismiss it. */
  error?: string;
};

const DB = "lg-scanner";
const STORE = "queue";
const EVENT = "lg-queue-change";
/** The app's base path (e.g. "/loyalty"), read from the scanner's own URL. */
export const basePath = () => (typeof location === "undefined" ? "" : location.pathname.split("/scanner")[0] ?? "");

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "clientRef" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => {
      db.close();
      resolve(req.result);
    };
    t.onerror = () => {
      db.close();
      reject(t.error);
    };
  });
}

const changed = () => window.dispatchEvent(new Event(EVENT));

export function onQueueChange(fn: () => void) {
  window.addEventListener(EVENT, fn);
  return () => window.removeEventListener(EVENT, fn);
}

export const newRef = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

type Place = Pick<QueuedScan, "orgId" | "locationId" | "currency">;
let place: Place = {};
/** The business and branch this phone is working at now; every scan saved offline carries it. */
export function setPlace(p: Place) {
  place = p;
}

export async function enqueue(scan: Omit<QueuedScan, "clientRef" | "at"> & { clientRef?: string }) {
  const item: QueuedScan = { ...place, ...scan, clientRef: scan.clientRef ?? newRef(), at: new Date().toISOString() };
  await tx("readwrite", (s) => s.put(item));
  changed();
  return item;
}

export async function listQueue(): Promise<QueuedScan[]> {
  if (typeof indexedDB === "undefined") return [];
  const all = await tx<QueuedScan[]>("readonly", (s) => s.getAll() as IDBRequest<QueuedScan[]>);
  return all.sort((a, b) => a.at.localeCompare(b.at));
}

export async function removeQueued(clientRef: string) {
  await tx("readwrite", (s) => s.delete(clientRef));
  changed();
}

async function markFailed(item: QueuedScan, error: string) {
  await tx("readwrite", (s) => s.put({ ...item, error }));
  changed();
}

let syncing: Promise<{ sent: number; failed: number }> | null = null;

/** Send everything waiting (one at a time, oldest first). Safe to call often. */
export function syncQueue() {
  syncing ??= (async () => {
    let sent = 0;
    let failed = 0;
    try {
      for (const item of await listQueue()) {
        if (item.error) continue;
        if (!navigator.onLine) break;
        let res: Response;
        try {
          res = await fetch(`${basePath()}/api/scanner/sync`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            credentials: "same-origin",
            body: JSON.stringify(item),
          });
        } catch {
          break; // still offline: try again later
        }
        if (res.ok) {
          await removeQueued(item.clientRef);
          sent++;
        } else if (res.status === 401) {
          break; // logged out: keep it until they log back in
        } else if (res.status >= 500) {
          break;
        } else {
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          await markFailed(item, body.error ?? "Couldn't sync");
          failed++;
        }
      }
    } finally {
      syncing = null;
    }
    return { sent, failed };
  })();
  return syncing;
}
