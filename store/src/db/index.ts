import { drizzle, type DrizzleD1Database } from "drizzle-orm/d1";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import * as schema from "./schema";

export type DB = DrizzleD1Database<typeof schema>;

const g = globalThis as unknown as { __storeD1?: D1Database };

/** Tests (and scripts) can point the app at their own D1 database. */
export function useD1(d1: D1Database) {
  g.__storeD1 = d1;
}

/** Drizzle over the DB binding (Cloudflare D1) for the current request. */
export function getDb(): DB {
  const d1 = g.__storeD1 ?? getCloudflareContext().env.DB;
  return drizzle(d1, { schema });
}

/**
 * `db.select()…` works like a normal Drizzle client but binds to the current
 * request's D1 database each time (Workers can't share one across requests).
 */
export const db = new Proxy({} as DB, {
  get(_t, prop) {
    const real = getDb();
    const v = Reflect.get(real, prop);
    return typeof v === "function" ? v.bind(real) : v;
  },
});

export { schema };
