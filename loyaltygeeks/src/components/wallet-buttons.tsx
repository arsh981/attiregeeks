import { appleWalletUrl, googleWalletUrl, walletStatus } from "@/server/wallet";

/** "Add to Apple Wallet" / "Add to Google Wallet" buttons for one customer's card. */
export function WalletButtons({ customerId, className = "" }: { customerId: string; className?: string }) {
  const { apple, google } = walletStatus();
  if (!apple && !google) return null;
  return (
    <div className={`grid gap-2 sm:grid-cols-2 ${className}`}>
      {apple && (
        <a
          href={appleWalletUrl(customerId)}
          className="flex items-center justify-center gap-2 rounded-xl bg-black px-4 py-3 text-sm font-semibold text-white hover:bg-slate-800"
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true">
            <path d="M3 6a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3zm2 3h14V7H5zm0 3h14v-1.5H5zm0 3h14v-1.5H5z" />
          </svg>
          Add to Apple Wallet
        </a>
      )}
      {google && (
        <a
          href={googleWalletUrl(customerId)}
          className="flex items-center justify-center gap-2 rounded-xl bg-black px-4 py-3 text-sm font-semibold text-white hover:bg-slate-800"
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
            <rect x="3" y="4" width="18" height="16" rx="3" fill="#4285F4" />
            <rect x="3" y="8" width="18" height="12" rx="3" fill="#34A853" />
            <rect x="3" y="12" width="18" height="8" rx="3" fill="#FBBC04" />
            <rect x="3" y="15" width="18" height="5" rx="2.5" fill="#EA4335" />
          </svg>
          Add to Google Wallet
        </a>
      )}
    </div>
  );
}
