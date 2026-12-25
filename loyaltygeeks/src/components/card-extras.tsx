import type { ReactNode } from "react";
import { ShareLink } from "@/components/share-link";
import { shortDate, type CardExtras } from "@/server/features";

function Box({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mt-4 rounded-3xl bg-white p-6 shadow-card ring-1 ring-slate-900/5">
      <div className="text-sm font-semibold">{title}</div>
      {children}
    </div>
  );
}

const pts = (n: number) => `${n.toLocaleString("en-US")} points`;

/** Offers, stamps, challenges, VIP and the invite link on a customer's card page. Shows only what's switched on. */
export function CardExtrasView({ extras: x, orgName, inviteUrl }: { extras: CardExtras; orgName: string; inviteUrl: string }) {
  return (
    <>
      {x.boost && (
        <p className={`mt-4 rounded-2xl p-4 text-center text-sm font-medium ring-1 ${x.boost.now ? "bg-amber-50 text-amber-900 ring-amber-200" : "bg-white text-slate-600 ring-slate-900/5"}`}>
          {x.boost.now ? "On right now: " : ""}
          {x.boost.text}
        </p>
      )}
      {x.birthday?.ready && (
        <div className="mt-4 rounded-3xl bg-amber-50 p-6 ring-1 ring-amber-200">
          <div className="text-xs font-medium text-amber-800">Happy birthday!</div>
          <div className="mt-1 text-lg font-bold text-amber-950">{x.birthday.percent}% off today</div>
          <p className="mt-2 text-xs text-amber-800">Show this card at the counter today to use it once.</p>
        </div>
      )}
      {x.offers?.map((o) => (
        <div key={o.id} className="mt-4 rounded-3xl bg-emerald-50 p-6 ring-1 ring-emerald-200">
          <div className="text-xs font-medium text-emerald-800">Offer for you, until {shortDate(o.expiresAt)}</div>
          <div className="mt-1 text-lg font-bold text-emerald-950">{o.title}</div>
          {o.body && <p className="mt-1 text-sm text-emerald-900">{o.body}</p>}
          <p className="mt-2 text-xs text-emerald-800">Show this card at the counter to use it once.</p>
        </div>
      ))}
      {x.stamps && (
        <Box title="Stamp card">
          <div className="mt-3 flex flex-wrap gap-2" role="img" aria-label={`${x.stamps.have} of ${x.stamps.needed} stamps`}>
            {Array.from({ length: x.stamps.needed }, (_, i) => (
              <span
                key={i}
                className={`grid h-8 w-8 place-items-center rounded-full text-sm ${i < x.stamps!.have ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-400"}`}
              >
                {i < x.stamps!.have ? "★" : i + 1}
              </span>
            ))}
          </div>
          <p className="mt-3 text-sm text-slate-600">
            {x.stamps.ready ? <strong className="text-emerald-600">{x.stamps.reward} ready. Ask at the counter.</strong> : `Collect ${x.stamps.needed} stamps to get: ${x.stamps.reward}`}
          </p>
        </Box>
      )}
      {x.challenges.length > 0 && (
        <Box title="Challenges">
          <ul className="mt-2 divide-y divide-slate-100 text-sm">
            {x.challenges.map((c) => (
              <li key={c.id} className="py-3">
                <div className="flex justify-between gap-3">
                  <span className="font-medium">{c.name}</span>
                  <span className={c.done ? "shrink-0 font-semibold text-emerald-600" : "shrink-0 text-slate-500"}>{c.done ? `Done, +${pts(c.points)}` : c.label}</span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full rounded-full bg-brand-600" style={{ width: `${Math.min(100, (c.have / c.target) * 100)}%` }} />
                </div>
                {!c.done && (
                  <p className="mt-1.5 text-xs text-slate-500">
                    {c.goal} to get {pts(c.points)}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </Box>
      )}
      {x.vip?.expiresAt && (
        <Box title={`${x.vip.name} member`}>
          <p className="mt-1 text-sm text-slate-600">
            {x.vip.bonusPct > 0 && `You earn ${x.vip.bonusPct}% extra points. `}
            {x.vip.perk && `${x.vip.perk}. `}Active until {shortDate(x.vip.expiresAt)}.
          </p>
        </Box>
      )}
      {x.referral && (
        <Box title="Invite a friend">
          <p className="mt-1 text-sm text-slate-600">
            When a friend joins with your link and makes their first purchase, you get {pts(x.referral.referrerPoints)} and they get {pts(x.referral.friendPoints)}.
          </p>
          <ShareLink url={inviteUrl} text={`Join ${orgName} rewards with my link and we both get points:`} className="mt-3 w-full rounded-xl bg-brand-600 py-2.5 text-sm font-semibold text-white hover:bg-brand-700" />
        </Box>
      )}
    </>
  );
}
