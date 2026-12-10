import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

export const TEST_DB = process.env.TEST_DATABASE_URL ?? "postgres://lg:lg@localhost:5432/loyaltygeeks_test";

export default async function setup() {
  const client = postgres(TEST_DB, { max: 1, onnotice: () => {} });
  await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
  await client.end();
}
