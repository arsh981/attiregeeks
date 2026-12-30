import Link from "next/link";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { Icon } from "@/components/icons";
import { reviewAskStatus } from "@/server/staff";
import { askReview } from "./actions";
import { SaleDone, SubmitButton } from "./ui";

/**
 * Shown on the scan page after points are added: what was added, the new balance, a way back to
 * that card, and the review ask. It stays until the next card, so staff can still catch a mistake.
 */
export async function LastCustomer({ org, customerId, msg }: { org: { id: string; scannerReviewPrompt: boolean }; customerId: string; msg?: string }) {
  const [c] = await db
    .select({ name: schema.customers.name, phone: schema.customers.phone, email: schema.customers.email, points: schema.customers.pointsBalance })
    .from(schema.customers)
    .where(and(eq(schema.customers.id, customerId), eq(schema.customers.orgId, org.id)));
  if (!c) return null;
  const review = org.scannerReviewPrompt ? await reviewAskStatus(org.id, customerId) : null;
  return (
    <div className="animate-pop overflow-hidden rounded-2xl bg-emerald-400/10 ring-1 ring-emerald-300/30">
      <SaleDone />
      <Link href={`/scanner/c/${customerId}`} className="flex items-center gap-3 p-3.5">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-emerald-400/25 text-emerald-100">
          <Icon name="check" className="h-5 w-5" />
        </span>
        <span role="status" className="min-w-0 flex-1">
          <span className="block font-semibold">{msg ?? "Done"}</span>
          <span className="block truncate text-xs text-white/60">
            {c.name || c.phone || c.email || "Customer"} · {c.points.toLocaleString("en-US")} points now
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-0.5 text-xs font-semibold text-white/70">
          Open card <Icon name="chevronRight" className="h-4 w-4" />
        </span>
      </Link>
      {review?.ok && (
        <form action={askReview} className="flex items-center gap-3 border-t border-white/10 p-3.5">
          <input type="hidden" name="id" value={customerId} />
          <input type="hidden" name="from" value="scan" />
          <Icon name="star" className="h-5 w-5 shrink-0 text-amber-300" />
          <div className="min-w-0 flex-1 text-sm">
            <div className="font-medium">Ask {c.name?.split(" ")[0] ?? "them"} for a review?</div>
            <div className="text-xs text-white/60">We&apos;ll {review.channel} a 10-second review link</div>
          </div>
          <div className="w-24 shrink-0">
            <SubmitButton variant="white" className="py-2.5 text-sm">
              Send
            </SubmitButton>
          </div>
        </form>
      )}
    </div>
  );
}
