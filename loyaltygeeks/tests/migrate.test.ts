import { describe, expect, it } from "vitest";
import postgres from "postgres";
import { migrate, readMigrations } from "../scripts/migrate.mjs";
import { TEST_DB } from "./global-setup";

describe("migrations before a production build", () => {
  it("applies a migration dated before ones already run, instead of skipping it", async () => {
    const sql = postgres(TEST_DB, { max: 1, onnotice: () => {} });
    try {
      const all = readMigrations();
      expect(await migrate(sql, all)).toEqual([]); // test DB is already up to date

      // What happened on 23 Dec: a later-dated migration ran first, then an older one arrived.
      const older = { tag: "test_older", when: 1, hash: "test-older", statements: ["create table if not exists mig_probe (id int)"] };
      await sql`drop table if exists mig_probe`;
      await sql`delete from drizzle.__drizzle_migrations where hash = 'test-older'`;
      expect(await migrate(sql, [...all, older])).toEqual(["test_older"]);
      const [t] = await sql`select to_regclass('mig_probe') as t`;
      expect(t.t).toBe("mig_probe");
      expect(await migrate(sql, [...all, older])).toEqual([]); // and only once

      await sql`drop table mig_probe`;
      await sql`delete from drizzle.__drizzle_migrations where hash = 'test-older'`;
    } finally {
      await sql.end();
    }
  });
});

describe("database health check", () => {
  it("reads every table with its full column list", async () => {
    const { GET } = await import("@/app/api/health/db/route");
    const res = await GET();
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.tables).toBeGreaterThan(20);
  });
});
