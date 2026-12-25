import { is, sql } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import { db, schema } from "@/db";

const tables = (Object.values(schema) as unknown[]).filter((t): t is PgTable => is(t, PgTable));

/**
 * Database check: GET /api/health/db answers { ok: true } when every table and column this
 * version's code reads exists (its migrations have run). Each table is read with its full
 * column list and no rows, so a missing column fails here.
 * On failure it answers { ok: false } and writes the reason to the server logs
 * (Cloudflare: Worker > Observability), never to the response.
 */
export async function GET() {
  try {
    await Promise.all(tables.map((t) => db.select().from(t).where(sql`false`)));
    return Response.json({ ok: true, tables: tables.length });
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
