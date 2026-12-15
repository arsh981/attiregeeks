import Link from "next/link";
import { unsubscribe } from "@/server/reminders";

export const metadata = { title: "Unsubscribe", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function Unsubscribe({ searchParams }: { searchParams: Promise<{ e?: string; t?: string }> }) {
  const { e = "", t = "" } = await searchParams;
  const ok = await unsubscribe(e, t);
  return (
    <div className="mx-auto w-full max-w-xl px-4 py-20 text-center">
      <h1 className="mb-4 text-3xl font-black">{ok ? "You're unsubscribed" : "That link didn't work"}</h1>
      <p className="mb-8 text-white/75">
        {ok
          ? `We won't send reminder emails to ${e} again. Order receipts and shipping updates still arrive.`
          : "The unsubscribe link looks incomplete. Open it again from the email, or reply to the email and we'll take you off the list."}
      </p>
      <Link href="/" className="btn-outline-neon px-6 py-3">
        Back to the shop
      </Link>
    </div>
  );
}
