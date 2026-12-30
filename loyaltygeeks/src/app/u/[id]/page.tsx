import { PendingButton } from "@/components/pending-button";
import { verifyUnsubscribeToken } from "@/server/messaging";
import { confirmUnsubscribe } from "./actions";

/** Unsubscribe page from the email footer. A button press (not just opening the link) unsubscribes, so link scanners can't. */
export default async function Unsubscribe({ params, searchParams }: PageProps<"/u/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  const t = typeof sp.t === "string" ? sp.t : "";
  const valid = /^[0-9a-f-]{36}$/i.test(id) && verifyUnsubscribeToken(id, t);
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
        {!valid ? (
          <p>This unsubscribe link isn&apos;t valid.</p>
        ) : sp.done === "1" ? (
          <>
            <h1 className="text-xl font-semibold">You&apos;re unsubscribed</h1>
            <p className="mt-2 text-sm text-slate-600">You won&apos;t get any more messages from us.</p>
          </>
        ) : (
          <form action={confirmUnsubscribe}>
            <h1 className="text-xl font-semibold">Unsubscribe?</h1>
            <p className="mt-2 text-sm text-slate-600">You&apos;ll stop getting offers, birthday rewards and review requests.</p>
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="t" value={t} />
            <PendingButton className="mt-4 w-full rounded-lg bg-slate-900 py-2.5 font-medium text-white">Unsubscribe</PendingButton>
          </form>
        )}
      </div>
    </div>
  );
}
