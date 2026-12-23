import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { canExportCustomers, getAuth } from "@/lib/auth";
import { customersCsv } from "@/lib/customer-export";
import { exportCustomers } from "@/server/segments";
import { isUuid } from "@/server/wallet";

const TZ = process.env.BUSINESS_TIME_ZONE || "America/Vancouver";

/** The customer list as a spreadsheet, with the same search and segment as the Customers page. */
export async function GET(req: Request) {
  const auth = await getAuth();
  if (!auth || (!auth.access && !auth.isAdmin) || !canExportCustomers(auth)) return new Response("Not found", { status: 404 });

  const sp = new URL(req.url).searchParams;
  const segId = sp.get("segment");
  let rules = {};
  if (segId) {
    const [seg] = isUuid(segId)
      ? await db.select().from(schema.segments).where(and(eq(schema.segments.id, segId), eq(schema.segments.orgId, auth.org.id)))
      : [];
    // Never fall back to everyone: the file would not be the list that was asked for.
    if (!seg) return new Response("Not found", { status: 404 });
    rules = seg.rules;
  }

  const rows = await exportCustomers(auth.org.id, { rules, q: sp.get("q") ?? "" });
  const today = new Date().toLocaleDateString("en-CA", { timeZone: TZ });
  return new Response(customersCsv(rows, { currency: auth.org.currency, timeZone: TZ }), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="customers-${today}.csv"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
