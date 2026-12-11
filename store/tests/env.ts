import { afterAll, beforeAll } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { getPlatformProxy } from "wrangler";
import { useD1 } from "@/db";

// Never call real services from tests.
for (const k of ["RESEND_API_KEY", "STRIPE_SECRET_KEY", "PRINTFUL_API_TOKEN"]) delete process.env[k];
process.env.APP_URL = "https://shop.test";
process.env.WRANGLER_SEND_METRICS = "false";

let dispose: (() => Promise<void>) | undefined;

/** A fresh in-memory D1 database (real workerd SQLite via Miniflare) per test file, with migrations applied. */
beforeAll(async () => {
  const proxy = await getPlatformProxy<{ DB: D1Database }>({ configPath: "tests/wrangler.test.jsonc", persist: false });
  dispose = proxy.dispose;
  const dir = path.resolve("migrations");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    const statements = readFileSync(path.join(dir, file), "utf8")
      .split("--> statement-breakpoint")
      .map((s) => s.replace(/^\s*--.*$/gm, "").trim())
      .filter(Boolean);
    await proxy.env.DB.batch(statements.map((s) => proxy.env.DB.prepare(s)));
  }
  useD1(proxy.env.DB);
}, 60_000);

afterAll(async () => {
  await dispose?.();
});
