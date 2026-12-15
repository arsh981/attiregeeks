import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import * as schema from "./schema";

const url = () => process.env.DATABASE_URL ?? "postgres://lg:lg@localhost:5432/loyaltygeeks";
const make = (opts: postgres.Options<Record<string, never>>) => drizzle(postgres(url(), opts), { schema });
type DrizzleDb = ReturnType<typeof make>;

// Cloudflare Workers can't reuse a database connection across requests, so there each
// request gets its own small client. Node (local dev, tests, Vercel) keeps one shared pool.
const onWorkers = typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";
const perRequest = new WeakMap<object, DrizzleDb>();

const globalForDb = globalThis as unknown as { lgDb?: DrizzleDb };

function current(): DrizzleDb {
  if (onWorkers) {
    const { ctx } = getCloudflareContext();
    let d = perRequest.get(ctx);
    if (!d) {
      d = make({ max: 5, fetch_types: false });
      perRequest.set(ctx, d);
    }
    return d;
  }
  globalForDb.lgDb ??= make({ max: process.env.NODE_ENV === "production" ? 3 : 10 });
  return globalForDb.lgDb;
}

/** Drizzle database. Resolves to the right connection for the current request. */
export const db: DrizzleDb = new Proxy({} as DrizzleDb, {
  get(_t, prop) {
    const d = current();
    const v = Reflect.get(d, prop, d);
    return typeof v === "function" ? v.bind(d) : v;
  },
});

export type DB = DrizzleDb;
export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
export { schema };
