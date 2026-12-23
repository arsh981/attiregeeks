// Applies database migrations before a production build, so new code never goes live
// ahead of the columns it reads.
//
// Unlike `drizzle-kit migrate`, this applies EVERY migration the database hasn't run,
// whatever its date. drizzle-kit silently skips a migration dated before the newest one
// already applied, which took the live site down on 23 Dec 2026.
//
// It only touches the database for production builds: Vercel production, or Cloudflare
// Workers Builds of main. PR previews and local builds skip it. Any failure fails the build.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "drizzle");
const env = process.env;

function skipReason() {
  if (!env.DATABASE_URL) return "DATABASE_URL isn't set for this build";
  if (env.VERCEL_ENV && env.VERCEL_ENV !== "production") return `Vercel ${env.VERCEL_ENV} build`;
  if (env.WORKERS_CI_BRANCH && env.WORKERS_CI_BRANCH !== "main") return `Cloudflare build of branch ${env.WORKERS_CI_BRANCH}`;
  if (!env.VERCEL_ENV && !env.WORKERS_CI && !env.MIGRATE) return "not a production build (set MIGRATE=1 to run it here)";
  return null;
}

export function readMigrations(folder = dir) {
  const journal = JSON.parse(fs.readFileSync(path.join(folder, "meta", "_journal.json"), "utf8"));
  return journal.entries.map((e) => {
    const sql = fs.readFileSync(path.join(folder, `${e.tag}.sql`), "utf8");
    return {
      tag: e.tag,
      when: e.when,
      hash: crypto.createHash("sha256").update(sql).digest("hex"),
      statements: sql.split("--> statement-breakpoint").map((s) => s.trim()).filter(Boolean),
    };
  });
}

/** Run every migration the database hasn't recorded, oldest first. Returns the tags applied. */
export async function migrate(sql, migrations = readMigrations()) {
  await sql`create schema if not exists drizzle`;
  await sql`create table if not exists drizzle.__drizzle_migrations (id serial primary key, hash text not null, created_at bigint)`;
  // One migrator at a time (Vercel and Cloudflare can build the same commit at once).
  return sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(81726354)`;
    const done = await tx`select hash, created_at from drizzle.__drizzle_migrations`;
    const hashes = new Set(done.map((r) => r.hash));
    const times = new Set(done.map((r) => String(r.created_at)));
    const applied = [];
    for (const m of migrations) {
      // A file edited after it ran keeps its date, so either match counts as applied.
      if (hashes.has(m.hash) || times.has(String(m.when))) continue;
      for (const s of m.statements) await tx.unsafe(s);
      await tx`insert into drizzle.__drizzle_migrations (hash, created_at) values (${m.hash}, ${m.when})`;
      applied.push(m.tag);
    }
    return applied;
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const why = skipReason();
  if (why) {
    console.log(`[migrate] skipped: ${why}`);
  } else {
    const sql = postgres(env.DATABASE_URL.trim().replace(/^["']|["']$/g, ""), { max: 1, onnotice: () => {} });
    try {
      const applied = await migrate(sql);
      console.log(applied.length ? `[migrate] applied ${applied.join(", ")}` : "[migrate] database is up to date");
    } catch (e) {
      console.error("[migrate] FAILED, stopping the build so this code doesn't go live:", e?.message ?? e);
      process.exitCode = 1;
    } finally {
      await sql.end();
    }
  }
}
