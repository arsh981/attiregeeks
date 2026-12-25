import { notFound } from "next/navigation";
import { and, eq, isNull } from "drizzle-orm";
import { PendingButton } from "@/components/pending-button";
import { db, schema } from "@/db";
import { submitFeedback } from "./actions";

export default async function ReviewLanding({ params, searchParams }: PageProps<"/r/[token]">) {
  const { token } = await params;
  const sp = await searchParams;
  const [row] = await db
    .select({ req: schema.reviewRequests, org: schema.organizations, loc: schema.locations, customer: schema.customers })
    .from(schema.reviewRequests)
    .innerJoin(schema.organizations, eq(schema.organizations.id, schema.reviewRequests.orgId))
    .innerJoin(schema.customers, eq(schema.customers.id, schema.reviewRequests.customerId))
    .leftJoin(schema.locations, eq(schema.locations.id, schema.reviewRequests.locationId))
    .where(and(eq(schema.reviewRequests.token, token), isNull(schema.organizations.deletedAt)));
  if (!row) notFound();
  const googleUrl = row.loc?.googleReviewUrl ?? row.org.googleReviewUrl;
  const done = !!row.req.respondedAt || sp.done === "1";

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
        <p className="text-sm text-slate-500">{[row.org.name, row.loc?.name].filter(Boolean).join(" · ")}</p>
        {done ? (
          <>
            <h1 className="mt-2 text-2xl font-bold">Thank you{row.customer.name ? `, ${row.customer.name.split(" ")[0]}` : ""}!</h1>
            <p className="mt-2 text-slate-600">Your feedback went straight to the team.</p>
          </>
        ) : (
          <>
            <h1 className="mt-2 text-2xl font-bold">How was your visit?</h1>
            <form action={submitFeedback} className="mt-4 space-y-4">
              <input type="hidden" name="token" value={token} />
              <div className="stars flex flex-row-reverse justify-center gap-1 text-4xl">
                {[5, 4, 3, 2, 1].map((n) => (
                  <label key={n}>
                    <input type="radio" name="rating" value={n} required className="sr-only" />
                    <span aria-label={`${n} stars`}>★</span>
                  </label>
                ))}
              </div>
              <textarea
                name="body"
                rows={3}
                placeholder="Tell us more (optional)"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <PendingButton className="w-full rounded-lg bg-brand-600 py-2.5 font-medium text-white">Send feedback</PendingButton>
            </form>
          </>
        )}
        {googleUrl && (
          <div className="mt-6 border-t border-slate-100 pt-4">
            <p className="text-sm text-slate-600">Want to share it publicly too?</p>
            <a
              href={googleUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 inline-block rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium hover:bg-slate-50"
            >
              Leave a Google review
            </a>
          </div>
        )}
      </div>
    </div>
  );
}
