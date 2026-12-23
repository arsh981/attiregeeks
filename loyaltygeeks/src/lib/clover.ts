/** Pure Clover POS helpers (no database or network), so they are easy to test. */

export type CloverEnv = "sandbox" | "production";
export type CloverRegion = "na" | "eu" | "la";

/** Web host (merchant sign-in / authorize) and API host for an environment and region. */
export function cloverHosts(env: CloverEnv, region: CloverRegion = "na") {
  if (env === "sandbox") return { web: "https://sandbox.dev.clover.com", api: "https://apisandbox.dev.clover.com" };
  const sub = region === "na" ? "" : `${region}.`;
  return { web: `https://www.${sub}clover.com`, api: `https://api.${sub}clover.com` };
}

/** One change Clover tells us about, e.g. { merchantId, kind: "P", id: "ABC123", type: "CREATE" }. */
export type CloverEvent = { merchantId: string; kind: string; id: string; type: string; ts: number | null };

/**
 * Flatten a Clover webhook body. Clover sends
 * { appId, merchants: { <merchantId>: [{ objectId: "P:ABC123", type: "CREATE", ts }] } }.
 */
export function parseCloverWebhook(body: unknown): CloverEvent[] {
  const merchants = (body as { merchants?: unknown })?.merchants;
  if (!merchants || typeof merchants !== "object") return [];
  const out: CloverEvent[] = [];
  for (const [merchantId, updates] of Object.entries(merchants as Record<string, unknown>)) {
    if (!Array.isArray(updates)) continue;
    for (const u of updates as { objectId?: unknown; type?: unknown; ts?: unknown }[]) {
      if (typeof u?.objectId !== "string") continue;
      const i = u.objectId.indexOf(":");
      if (i <= 0) continue;
      out.push({
        merchantId,
        kind: u.objectId.slice(0, i),
        id: u.objectId.slice(i + 1),
        type: typeof u.type === "string" ? u.type : "",
        ts: typeof u.ts === "number" ? u.ts : null,
      });
    }
  }
  return out;
}

export type CloverMoney = { amount?: number | null; taxAmount?: number | null };
export type CloverPayment = CloverMoney & { id?: string; result?: string | null };

/**
 * What a Clover order is worth in points-earning money, in cents: successful payments
 * minus refunds, both before tax. Tips are already separate from `amount` in Clover.
 */
export function earnableCents(payments: CloverPayment[], refunds: CloverMoney[]): number {
  const net = (m: CloverMoney) => Math.max(0, (m.amount ?? 0) - (m.taxAmount ?? 0));
  const paid = payments.filter((p) => !p.result || p.result === "SUCCESS").reduce((s, p) => s + net(p), 0);
  const back = refunds.reduce((s, r) => s + net(r), 0);
  return Math.max(0, Math.round(paid - back));
}

/** Points for an order, with the tier bonus that was locked in when points were first given. */
export function cloverOrderPoints(cents: number, pointsPerDollar: number, bonusPct: number): number {
  if (cents <= 0) return 0;
  const base = Math.floor((cents * pointsPerDollar) / 100);
  return bonusPct > 0 ? Math.floor((base * (100 + bonusPct)) / 100) : base;
}

/** Constant-time string compare (for the X-Clover-Auth header). */
export function safeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

export const CLOVER_STATE_COOKIE = "lg_clover_state";

/** What a card scanned on a Clover device holds: a member number (barcode cards) or the card's QR link. */
export type CardScan = { kind: "member"; member: string } | { kind: "customer"; id: string };

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/**
 * Reads a scanned LoyaltyGeeks card. Returns null for anything else (product barcodes, other
 * QR codes), so the Clover app can stay quiet and let Register treat it as an item scan.
 */
export function parseCardScan(raw: string): CardScan | null {
  const s = raw.trim();
  if (/^[0-9a-f]{8}$/i.test(s)) return { kind: "member", member: s.toUpperCase() };
  // QR cards hold https://…/scanner/c/<customer id> (older cards: /c/<customer id>).
  const m = /\/(?:scanner\/)?c\/([0-9a-f-]{36})(?:[/?#]|$)/i.exec(s);
  if (m && UUID.test(m[1])) return { kind: "customer", id: m[1].toLowerCase() };
  return null;
}
