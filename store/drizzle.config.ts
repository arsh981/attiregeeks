import { defineConfig } from "drizzle-kit";

// Migrations are plain SQL files applied by Wrangler: `npm run db:migrate` (local) / `npm run db:migrate:remote`.
export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./migrations",
  dialect: "sqlite",
});
