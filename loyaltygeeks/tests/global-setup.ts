import postgres from "postgres";
import { migrate } from "../scripts/migrate.mjs";

export const TEST_DB = process.env.TEST_DATABASE_URL ?? "postgres://lg:lg@localhost:5432/loyaltygeeks_test";

export default async function setup() {
  const client = postgres(TEST_DB, { max: 1, onnotice: () => {} });
  await migrate(client);
  await client.end();
}
