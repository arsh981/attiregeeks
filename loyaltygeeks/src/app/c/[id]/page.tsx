import Link from "next/link";
import QRCode from "qrcode";
import { CardExtrasView } from "@/components/card-extras";
import { WalletButtons } from "@/components/wallet-buttons";
import { appUrl } from "@/server/messaging";
import { cardImageUrl, cardSummary, getCardData, scanUrl, verifyCardToken, walletStatus } from "@/server/wallet";

/** A customer's loyalty card: points, progress to the next reward, QR code and wallet buttons. */
export default async function CardPage({ params, searchParams }: PageProps<"/c/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  const t = typeof sp.t === "string" ? sp.t : "";
  const data = verifyCardToken(id, t) ? await getCardData(id) : null;
  if (!data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
        <p className="rounded-2xl bg-white p-6 text-center shadow-card">This card link isn&apos;t valid.</p>
      </div>
    );
  }
  const { org, customer, rewards } = data;
  const s = cardSummary(data);
  const next = rewards.find((r) => r.cost > customer.pointsBalance);
  const progress = next ? Math.max(0, Math.round((customer.pointsBalance / next.cost) * 100)) : 100;
  const qr = await QRCode.toString(scanUrl(customer.id), { type: "svg", margin: 0, color: { dark: "#1e1b4b", light: "#ffffff" } });
  const wallets = walletStatus();
  // The business's own card design, if they set one.
  const d = data.design;
  const custom = d && d.version > 0 ? { backgroundColor: d.backgroundColor, color: d.textColor } : undefined;
  const logo = d?.images.includes("logo@2x.png") ? cardImageUrl(org.id, "logo@2x.png", d.version) : null;

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-8">
      <div className="mx-auto max-w-sm">
        {sp.joined === "1" && (
          <p className="mb-4 rounded-2xl bg-emerald-50 p-4 text-sm text-emerald-900 ring-1 ring-emerald-200">
            Welcome to {org.name} Rewards! Save this card so you can show it at the counter.
          </p>
        )}
        <div className={`${custom ? "" : "bg-brand-gradient"} relative overflow-hidden rounded-3xl p-6 text-white shadow-lift`} style={custom}>
          <div className="absolute -top-16 -right-10 h-48 w-48 rounded-full bg-white/10 blur-2xl" />
          <div className="relative flex items-center justify-between">
            {logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={logo} alt={org.name} className="h-9 max-w-[60%] object-contain object-left" />
            ) : (
              <div className="font-semibold">{org.name}</div>
            )}
            {s.tier ? (
              <div className="rounded-full bg-white/20 px-3 py-0.5 text-xs font-semibold tracking-wide uppercase">{s.tier}</div>
            ) : (
              <div className="text-xs text-white/70">Member {s.member}</div>
            )}
          </div>
          <div className="relative mt-8 text-xs font-medium tracking-wider text-white/70 uppercase">Points</div>
          <div className="relative text-5xl font-bold tracking-tight">{s.balance.toLocaleString("en-US")}</div>
          <div className="relative mt-4 h-2 overflow-hidden rounded-full bg-white/20">
            <div className="h-full rounded-full bg-white" style={{ width: `${progress}%` }} />
          </div>
          <div className="relative mt-2 flex justify-between text-sm">
            <span>{s.name}</span>
            <span className="font-medium">{s.nextReward}</span>
          </div>
        </div>

        <div className="mt-4 rounded-3xl bg-white p-6 text-center shadow-card ring-1 ring-slate-900/5">
          <div className="mx-auto h-44 w-44" dangerouslySetInnerHTML={{ __html: qr }} />
          <p className="mt-2 font-mono text-xs text-slate-400">Member {s.member}</p>
          <p className="mt-2 text-sm text-slate-500">Show this at the counter to earn and use points.</p>
          <WalletButtons customerId={customer.id} className="mt-5" />
          {!wallets.apple && !wallets.google && (
            <p className="mt-4 text-xs text-slate-400">Tip: bookmark this page or add it to your home screen.</p>
          )}
        </div>

        {data.extras && (
          <CardExtrasView extras={data.extras} orgName={org.name} inviteUrl={appUrl(`/s/${org.slug}/join?ref=${s.member}`)} />
        )}

        {(rewards.length > 1 || s.tierLine) && (
          <div className="mt-4 rounded-3xl bg-white p-6 shadow-card ring-1 ring-slate-900/5">
            {s.tierLine && (
              <p className="text-sm text-slate-600">
                <span className="font-semibold text-slate-900">{s.tier}</span> · {s.tierLine}
              </p>
            )}
            {rewards.length > 1 && (
              <>
                <div className={`text-sm font-semibold ${s.tierLine ? "mt-4" : ""}`}>Rewards</div>
                <ul className="mt-2 divide-y divide-slate-100 text-sm">
                  {rewards.map((r) => {
                    const left = r.cost - customer.pointsBalance;
                    return (
                      <li key={r.id ?? "standard"} className="flex items-center justify-between py-2">
                        <span>
                          {r.label} <span className="text-slate-400">· {r.cost.toLocaleString("en-US")} pts</span>
                        </span>
                        <span className={left <= 0 ? "font-semibold text-emerald-600" : "text-slate-400"}>
                          {left <= 0 ? "Ready" : `${left.toLocaleString("en-US")} pts to go`}
                        </span>
                      </li>
                    );
                  })}
                </ul>
                <p className="mt-2 text-xs text-slate-400">Ask at the counter to use a reward.</p>
              </>
            )}
          </div>
        )}

        <p className="mt-4 text-center text-sm text-slate-500">{s.howItWorks}</p>
        <Link href={`/s/${org.slug}`} className="mt-4 block text-center text-sm font-medium text-brand-600">
          Order ahead from {org.name}
        </Link>
      </div>
    </div>
  );
}
