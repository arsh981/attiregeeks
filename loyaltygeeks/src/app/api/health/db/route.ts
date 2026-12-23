import { sql } from "drizzle-orm";
import { db, schema } from "@/db";

/**
 * Database check: GET /api/health/db answers { ok: true } when a query works and the
 * points ledger, businesses and shift log have every column this version writes (its migrations have run).
 * On failure it answers { ok: false } and writes the reason to the server logs
 * (Cloudflare: Worker > Observability), never to the response.
 */
export async function GET() {
  try {
    await Promise.all([
      db.select().from(schema.pointsTransactions).where(sql`false`),
      db.select().from(schema.organizations).where(sql`false`),
      db.select().from(schema.staffActions).where(sql`false`),
    ]);
    return Response.json({ ok: true });
  } catch (e) {
    const err = e as { message?: string; cause?: unknown };
    const cause = err.cause as { code?: string; message?: string; name?: string } | undefined;
    const scrub = (s?: string) => (s ?? "").replace(/postgres(ql)?:\/\/[^\s"']+/g, "postgres://***");
    console.error(
      `db health failed: ${scrub(cause?.name)} ${scrub(cause?.code)} ${scrub(cause?.message ?? err.message)}`,
    );
    return Response.json({ ok: false }, { status: 503 });
  }
}
