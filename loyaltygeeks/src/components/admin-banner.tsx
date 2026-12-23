import { getAuth } from "@/lib/auth";
import { PendingButton } from "@/components/pending-button";
import { leaveBusinessAction } from "@/app/admin/actions";

/** Shown while a platform admin works in someone else's business, so it's never a surprise whose it is. */
export async function AdminBanner() {
  const auth = await getAuth();
  if (!auth?.viaAdmin) return null;
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 bg-amber-400 px-4 py-2 text-sm font-medium text-slate-900">
      <span>
        You&apos;re managing <b>{auth.org.name}</b> as a LoyaltyGeeks admin. Changes are real.
      </span>
      <form action={leaveBusinessAction}>
        <PendingButton className="rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white hover:bg-slate-800">Back to admin</PendingButton>
      </form>
    </div>
  );
}
