import { requireAdmin } from "@/lib/admin-auth";
import { listSubscribers } from "@/server/subscribers";
import { AdminNav } from "../nav";
import { ActionForm } from "../ui";
import { removeSubscriberAction, syncSubscribersAction } from "../actions";

export const metadata = { title: "Subscribers", robots: { index: false } };

export default async function AdminSubscribers() {
  await requireAdmin();
  const rows = await listSubscribers();
  const resendOn = Boolean(process.env.RESEND_API_KEY);
  const notSynced = rows.filter((r) => !r.resendSyncedAt).length;
  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      <AdminNav active="/admin/subscribers" />
      <h1 className="text-2xl font-black">Email subscribers</h1>
      <p className="mt-1 text-sm text-neutral-600">
        {rows.length} people signed up with the &ldquo;Subscribe&rdquo; box in the footer.{" "}
        {resendOn
          ? "New sign-ups are added to Resend automatically. Write and send newsletters in Resend → Broadcasts (free up to 1,000 contacts); Resend adds the unsubscribe link."
          : "Add RESEND_API_KEY to copy them to Resend, where you can send newsletters."}
      </p>

      <div className="mt-5 flex flex-wrap items-start gap-3">
        <a href="/admin/subscribers/export" className="rounded-full bg-ink px-5 py-2.5 text-sm font-semibold text-white hover:bg-black/80">
          Download CSV
        </a>
        {resendOn && notSynced > 0 && (
          <ActionForm action={syncSubscribersAction} submit={`Copy ${notSynced} to Resend`} pendingText="Copying…" className="flex items-center gap-3" />
        )}
      </div>

      <table className="mt-8 w-full text-left text-sm">
        <thead className="text-neutral-500">
          <tr>
            <th className="py-2">Email</th>
            <th>Site</th>
            <th>Signed up</th>
            <th>In Resend</th>
            <th />
          </tr>
        </thead>
        <tbody className="divide-y divide-black/5">
          {rows.map((r) => (
            <tr key={r.email}>
              <td className="py-2">{r.email}</td>
              <td>{r.brand === "wellness" ? "WellnessGeeks" : "AttireGeeks"}</td>
              <td>{r.createdAt.toLocaleDateString("en-CA", { year: "numeric", month: "short", day: "numeric" })}</td>
              <td>{r.resendSyncedAt ? "Yes" : "No"}</td>
              <td className="text-right">
                <form action={removeSubscriberAction}>
                  <input type="hidden" name="email" value={r.email} />
                  <button className="text-xs text-red-600 underline">Remove</button>
                </form>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
