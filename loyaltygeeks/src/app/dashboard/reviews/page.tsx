import Link from "next/link";
import { and, desc, eq, ne } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireAuth } from "@/lib/auth";
import { flashFrom } from "@/lib/forms";
import { aiEnabled } from "@/server/ai";
import { getLocations } from "@/server/queries";
import { reviewRequestStats } from "@/server/staff";
import { Badge, Button, Card, Empty, Field, Flash, Input, PageHeader, Select, Stars, Textarea } from "@/components/ui";
import { addReview, draftReply, saveReply } from "../actions";

export default async function ReviewsPage({ searchParams }: PageProps<"/dashboard/reviews">) {
  const auth = await requireAuth();
  const sp = await searchParams;
  const flash = flashFrom(sp);
  const showAll = sp.all === "1";
  const [rows, locations, asks] = await Promise.all([
    db
      .select({ r: schema.reviews, location: schema.locations.name })
      .from(schema.reviews)
      .leftJoin(schema.locations, eq(schema.locations.id, schema.reviews.locationId))
      .where(and(eq(schema.reviews.orgId, auth.org.id), showAll ? undefined : ne(schema.reviews.status, "replied")))
      .orderBy(desc(schema.reviews.createdAt))
      .limit(100),
    getLocations(auth),
    reviewRequestStats(auth.org.id),
  ]);

  return (
    <>
      <PageHeader
        title="Reviews"
        subtitle={
          <>
            Reply to every review in your brand voice.{" "}
            {aiEnabled() ? "AI drafts are on." : "AI is off (no API key), so drafts use a template."}{" "}
            <a href={showAll ? "?" : "?all=1"} className="text-brand-600">
              {showAll ? "Show only reviews needing a reply" : "Show all reviews"}
            </a>
          </>
        }
      />
      <Flash {...flash} />
      {!auth.org.googleReviewUrl && !locations.some((l) => l.googleReviewUrl) && (
        <p className="mb-5 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200 ring-inset">
          No Google review link yet, so customers only see your private feedback form.{" "}
          <Link href="/dashboard/settings" className="font-medium underline">
            Add it in Settings
          </Link>
        </p>
      )}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          {rows.length === 0 && <Empty>{showAll ? "No reviews yet." : "You're all caught up."}</Empty>}
          {rows.map(({ r, location }) => (
            <Card key={r.id}>
              <div className="flex flex-wrap items-center gap-2">
                <Stars n={r.rating} />
                <span className="font-medium">{r.authorName ?? "Anonymous"}</span>
                <Badge tone={r.source === "private" ? "amber" : "blue"}>{r.source === "private" ? "Private feedback" : r.source}</Badge>
                {location && <span className="text-sm text-slate-500">{location}</span>}
                <Badge tone={r.status === "replied" ? "green" : "gray"}>{r.status}</Badge>
              </div>
              {r.body && <p className="mt-2 text-sm text-slate-700">{r.body}</p>}
              <form action={saveReply} className="mt-3 space-y-2">
                <input type="hidden" name="id" value={r.id} />
                <Textarea name="reply" rows={3} defaultValue={r.replyText ?? r.replyDraft ?? ""} placeholder="Write a reply…" />
                <div className="flex gap-2">
                  <Button>Save reply</Button>
                  <Button variant="secondary" formAction={draftReply}>
                    {r.replyDraft ? "Redraft with AI" : "Draft with AI"}
                  </Button>
                </div>
              </form>
            </Card>
          ))}
        </div>
        <div className="space-y-6">
          <Card title="Review requests (last 30 days)">
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-slate-50 p-3">
                <div className="text-2xl font-bold text-slate-900">{asks.sent}</div>
                <div className="text-xs text-slate-500">sent</div>
              </div>
              <div className="rounded-xl bg-slate-50 p-3">
                <div className="text-2xl font-bold text-slate-900">{asks.responded}</div>
                <div className="text-xs text-slate-500">responded</div>
              </div>
              <div className="rounded-xl bg-brand-50 p-3">
                <div className="text-2xl font-bold text-brand-700">{asks.sent ? Math.round((asks.responded / asks.sent) * 100) : 0}%</div>
                <div className="text-xs text-brand-700">response rate</div>
              </div>
            </div>
            {asks.byStaff.length > 0 && (
              <ul className="mt-4 divide-y divide-slate-100 text-sm">
                {asks.byStaff.map((s) => (
                  <li key={s.name ?? "auto"} className="flex justify-between py-1.5">
                    <span>{s.name ?? "Automation"}</span>
                    <span className="text-slate-500">{s.sent} asked</span>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-xs text-slate-500">
              Staff send these from the scanner after a sale; the review automation sends the rest.
            </p>
          </Card>
          <Card title="Add a review" className="h-fit">
            <p className="mb-3 text-xs text-slate-500">
              Paste a review from Google or elsewhere to get a reply drafted. Automatic Google import is on the roadmap.
            </p>
            <form action={addReview} className="space-y-3">
              <Field label="Rating">
                <Select name="rating" defaultValue="5">
                  {[5, 4, 3, 2, 1].map((n) => (
                    <option key={n} value={n}>
                      {n} stars
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Reviewer name">
                <Input name="authorName" />
              </Field>
              <Field label="Review text">
                <Textarea name="body" rows={4} />
              </Field>
              <Field label="Location">
                <Select name="locationId">
                  {locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Source">
                <Select name="source">
                  <option value="google">Google</option>
                  <option value="other">Other</option>
                </Select>
              </Field>
              <Button className="w-full">Add and draft reply</Button>
            </form>
          </Card>
        </div>
      </div>
    </>
  );
}
