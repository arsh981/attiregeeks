// The Worker Cloudflare runs: OpenNext's Next.js handler plus scheduled jobs.
// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- .open-next/worker.js only exists after `opennextjs-cloudflare build`
// @ts-ignore
import { default as handler } from "./.open-next/worker.js";

type Env = { APP_URL?: string; CRON_SECRET?: string };

/** Which app route each cron in wrangler.jsonc runs. */
export const CRON_ROUTES: Record<string, string> = {
  "0 15 * * *": "/api/cron/printful", // retry unsent Printful orders, pick up missed tracking
  "0 16 * * *": "/api/cron/briefing", // owner's morning briefing (8 AM Vancouver in winter, 9 AM in summer)
  "30 * * * *": "/api/cron/alerts", // urgent alerts, each sent once
  "45 * * * *": "/api/cron/reminders", // cart and viewed-product reminders to shoppers who opted in
};

const worker = {
  fetch: handler.fetch,

  async scheduled(event: { cron: string }, env: Env, ctx: { waitUntil(p: Promise<unknown>): void }) {
    const route = CRON_ROUTES[event.cron];
    if (!env.CRON_SECRET || !route) return;
    const url = `${(env.APP_URL || "https://attiregeeks.com").replace(/\/$/, "")}${route}`;
    const res = await handler.fetch(new Request(url, { headers: { authorization: `Bearer ${env.CRON_SECRET}` } }), env, ctx);
    console.log(route, res.status, await res.text());
  },
};

export default worker;
