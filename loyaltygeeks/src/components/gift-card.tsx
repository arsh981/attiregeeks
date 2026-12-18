import QRCode from "qrcode";
import { formatMoney } from "@/lib/loyalty";
import { appUrl } from "@/server/messaging";

/** Public link printed in a gift card's QR code. The staff scanner opens it at the till. */
export const giftCardUrl = (code: string) => appUrl(`/g/${code}`);

/** A premium-looking gift card: business name, balance, code and a QR code to scan. */
export async function GiftCardArt({
  business,
  code,
  balanceCents,
  initialCents,
  cancelled,
  currency,
}: {
  business: string;
  code: string;
  balanceCents: number;
  initialCents: number;
  cancelled?: boolean;
  currency?: string;
}) {
  const qr = await QRCode.toString(giftCardUrl(code), { type: "svg", margin: 0, color: { dark: "#0f172a", light: "#ffffff" } });
  return (
    <div className="card-sheen relative overflow-hidden rounded-[28px] bg-[linear-gradient(135deg,#1e1b4b,#581c87_55%,#a21caf)] p-5 text-white shadow-2xl shadow-fuchsia-950/40 ring-1 ring-white/15">
      <div className="pointer-events-none absolute -top-16 -right-16 h-48 w-48 rounded-full bg-fuchsia-400/30 blur-3xl" />
      <div className="relative flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="text-[11px] font-semibold tracking-[0.2em] text-white/60 uppercase">Gift card</div>
          <div className="truncate text-lg font-semibold">{business}</div>
        </div>
        <div className="h-20 w-20 shrink-0 rounded-xl bg-white p-1.5" dangerouslySetInnerHTML={{ __html: qr }} />
      </div>
      <div className="relative mt-4">
        <div className="text-[11px] tracking-wider text-white/60 uppercase">{cancelled ? "Cancelled" : "Balance"}</div>
        <div className={`text-4xl font-bold tracking-tight tabular-nums ${cancelled ? "text-white/40 line-through" : ""}`}>{formatMoney(balanceCents, currency)}</div>
        <div className="mt-3 flex items-center justify-between text-xs text-white/70">
          <span className="font-mono text-sm tracking-[0.18em] text-white">{code}</span>
          <span>of {formatMoney(initialCents, currency)}</span>
        </div>
      </div>
    </div>
  );
}
