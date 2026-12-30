import Link from "next/link";
import { MAKE_DAYS, isNear, shipDays, type DeliveryEstimate } from "@/lib/delivery";

const ICONS = {
  delivery: "M3 7h11v9H3zM14 10h4l3 3v3h-7M7.5 18.5a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6ZM17 18.5a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6Z",
  returns: "M4 9h11a5 5 0 0 1 0 10H8M4 9l4-4M4 9l4 4",
  secure: "M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3",
};

function Row({ icon, title, children }: { icon: keyof typeof ICONS; title: React.ReactNode; children: React.ReactNode }) {
  return (
    <li className="flex gap-3.5">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true">
        <path d={ICONS[icon]} />
      </svg>
      <div className="min-w-0">
        <div className="font-medium">{title}</div>
        <div className="mt-0.5 text-mute">{children}</div>
      </div>
    </li>
  );
}

const range = ([a, b]: readonly [number, number]) => `${a}–${b} days`;

/** Under Add to cart: when it arrives, the returns promise and secure checkout. Products we ship ourselves have no estimate. */
export function Promises({ estimate }: { estimate: DeliveryEstimate | null }) {
  const link = "underline underline-offset-4";
  return (
    <ul className="promises mt-6 space-y-5 border-t border-line pt-6 text-sm text-bark">
      {estimate ? (
        <Row icon="delivery" title={
            <>
              Order today, estimated arrival{" "}
              <span className="whitespace-nowrap">
                {estimate.from} – {estimate.to}
              </span>
            </>
          }>
          To {estimate.place}, with tracking.
          <details className="mt-1.5">
            <summary className="cursor-pointer text-bark">Delivery times</summary>
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
              <dt>Made for you</dt>
              <dd className="whitespace-nowrap">{range(MAKE_DAYS)}</dd>
              <dt>Then, to Canada and the US</dt>
              <dd className="whitespace-nowrap">{range(shipDays("CA"))}</dd>
              <dt>Or anywhere else</dt>
              <dd className="whitespace-nowrap">{range(shipDays("GB"))}</dd>
            </dl>
            <p className="mt-2">
              Business days, Monday to Friday. Busy seasons can take longer.{!isNear(estimate.code) && " Your country may charge customs duties or taxes."}{" "}
              <Link href="/pages/shipping-policy" className={link}>
                Shipping policy
              </Link>
            </p>
          </details>
        </Row>
      ) : (
        <Row icon="delivery" title="Packed and shipped by our own team">
          Tracking included.
        </Row>
      )}
      {estimate && (
        <Row icon="returns" title="14-day returns">
          Send it back unworn and unwashed within 14 days of delivery. If it arrives damaged or wrong, we send a free replacement or a full refund.{" "}
          <Link href="/pages/refund-policy" className={link}>
            Return policy
          </Link>
        </Row>
      )}
      <Row icon="secure" title="Secure checkout">
        Payments are handled by Stripe.
      </Row>
    </ul>
  );
}
