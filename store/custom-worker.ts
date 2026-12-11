// The Worker Cloudflare runs: OpenNext's Next.js handler plus a daily cron.
// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- .open-next/worker.js only exists after `opennextjs-cloudflare build`
// @ts-ignore
import { default as handler } from "./.open-next/worker.js";

type Env = { APP_URL?: string; CRON_SECRET?: string };

const worker = {
  fetch: handler.fetch,

  /** Cron trigger (wrangler.jsonc): run the Printful check through the app's own route. */
  async scheduled(_event: unknown, env: Env, ctx: { waitUntil(p: Promise<unknown>): void }) {
    if (!env.CRON_SECRET) return;
    const url = `${(env.APP_URL || "https://attiregeeks.com").replace(/\/$/, "")}/api/cron/printful`;
    const res = await handler.fetch(new Request(url, { headers: { authorization: `Bearer ${env.CRON_SECRET}` } }), env, ctx);
    console.log("Printful daily check", res.status, await res.text());
  },
};

export default worker;
