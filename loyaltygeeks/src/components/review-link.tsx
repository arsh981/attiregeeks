import QRCode from "qrcode";
import { cx } from "@/components/ui";

export type ReviewShare = { url: string; message: string; subject: string; phone: string | null; email: string | null };

/** A customer's review link as a QR code, plus ways to send it from the staff member's own phone. */
export async function ReviewLinkShare({ share, dark }: { share: ReviewShare; dark?: boolean }) {
  const qr = await QRCode.toString(share.url, { type: "svg", margin: 0, color: { dark: "#0f172a", light: "#ffffff" } });
  const link = cx(
    "rounded-xl px-3 py-2 text-sm font-medium ring-1 ring-inset",
    dark ? "bg-white/10 text-white ring-white/15" : "text-brand-600 ring-slate-200 hover:bg-slate-50",
  );
  return (
    <div className={cx("flex gap-4", dark ? "items-center" : "flex-col")}>
      <div className="h-32 w-32 shrink-0 rounded-xl bg-white p-2 ring-1 ring-slate-200" role="img" aria-label="Review link QR code" dangerouslySetInnerHTML={{ __html: qr }} />
      <div className="min-w-0 space-y-3">
        <p className={cx("text-sm", dark ? "text-white/80" : "text-slate-600")}>Let the customer scan this with their phone camera, or send it yourself.</p>
        <div className="flex flex-wrap gap-2">
          {share.phone && (
            // Opens Messages with the text filled in. Works without a texting provider.
            <a href={`sms:${share.phone}?&body=${encodeURIComponent(share.message)}`} className={link}>
              Text from my phone
            </a>
          )}
          {share.email && (
            <a href={`mailto:${share.email}?subject=${encodeURIComponent(share.subject)}&body=${encodeURIComponent(share.message)}`} className={link}>
              Email from my app
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
