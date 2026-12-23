import { sql } from "drizzle-orm";
import { db, schema } from "@/db";

/**
 * Database check: GET /api/health/db answers { ok: true } when a query works and the
 * businesses and points ledger have every column this version uses (its migrations have run).
 * On failure it answers { ok: false } and writes the reason to the server logs
 * (Cloudflare: Worker > Observability), never to the response.
 */
export async function GET() {
  try {
    await db.select().from(schema.organizations).where(sql`false`);
    await db.select().from(schema.pointsTransactions).where(sql`false`);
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
