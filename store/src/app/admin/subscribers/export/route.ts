import { isAdmin } from "@/lib/admin-auth";
import { listSubscribers, subscribersCsv } from "@/server/subscribers";

/** CSV of all subscribers, for Mailchimp, Klaviyo or a spreadsheet. */
export async function GET() {
  if (!(await isAdmin())) return new Response("Not signed in", { status: 401 });
  const csv = subscribersCsv(await listSubscribers());
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="subscribers-${new Date().toISOString().slice(0, 10)}.csv"`,
      "cache-control": "no-store",
    },
  });
}
