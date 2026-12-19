// The Worker Cloudflare runs: OpenNext's Next.js handler plus scheduled jobs.
// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- .open-next/worker.js only exists after `opennextjs-cloudflare build`
// @ts-ignore
import { default as handler } from "./.open-next/worker.js";
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import resvgWasm from "@resvg/resvg-wasm/index_bg.wasm";
import { renderDesignPng } from "./src/lib/design/render";

type Env = {
  APP_URL?: string;
  CRON_SECRET?: string;
  ASSETS?: { fetch(req: Request): Promise<Response> };
  MEDIA?: { put(key: string, value: Uint8Array, opts?: { httpMetadata?: { contentType?: string } }): Promise<unknown> };
};
type Ctx = { waitUntil(p: Promise<unknown>): void };

/** Which app route each cron in wrangler.jsonc runs. */
export const CRON_ROUTES: Record<string, string> = {
  "0 15 * * *": "/api/cron/printful", // retry unsent Printful orders, pick up missed tracking
  "0 16 * * *": "/api/cron/briefing", // owner's morning briefing (8 AM Vancouver in winter, 9 AM in summer)
  "30 * * * *": "/api/cron/alerts", // urgent alerts, each sent once
  "45 * * * *": "/api/cron/reminders", // cart and viewed-product reminders to shoppers who opted in
  "*/20 * * * *": "/api/cron/designs", // design bot: a batch of drafts (or the day's five after 17:00 UTC), mockups, emails
};

/** Internal endpoint the design bot calls (through the WORKER_SELF_REFERENCE binding) to turn a design SVG into a PNG in R2. */
const RENDER_PATH = "/_internal/design-render";

let wasmReady: Promise<void> | null = null;
const assetCache = new Map<string, Promise<Uint8Array>>();

async function renderDesign(req: Request, env: Env) {
  if (!env.CRON_SECRET || req.headers.get("authorization") !== `Bearer ${env.CRON_SECRET}`) return new Response("Unauthorized", { status: 401 });
  if (!env.ASSETS || !env.MEDIA) return new Response("ASSETS or MEDIA binding missing", { status: 500 });
  const { svg, width, key } = (await req.json()) as { svg: string; width: number; key: string };
  if (!svg || !key?.startsWith("designs/") || !(width > 0 && width <= 3000)) return new Response("Bad request", { status: 400 });
  wasmReady ??= initWasm(resvgWasm as WebAssembly.Module);
  await wasmReady;
  const load = (path: string) => {
    if (!assetCache.has(path))
      assetCache.set(
        path,
        env.ASSETS!.fetch(new Request(`https://assets.local${path}`)).then(async (r) => {
          if (!r.ok) throw new Error(`asset ${path}: ${r.status}`);
          return new Uint8Array(await r.arrayBuffer());
        }),
      );
    return assetCache.get(path)!;
  };
  const png = await renderDesignPng(svg, { Resvg: Resvg as never, load, width });
  await env.MEDIA.put(key, png, { httpMetadata: { contentType: "image/png" } });
  return Response.json({ key, bytes: png.length });
}

const worker = {
  async fetch(req: Request, env: Env, ctx: Ctx) {
    if (req.method === "POST" && new URL(req.url).pathname === RENDER_PATH) {
      try {
        return await renderDesign(req, env);
      } catch (e) {
        console.error("design render failed", e);
        return new Response(String(e), { status: 500 });
      }
    }
    return handler.fetch(req, env, ctx);
  },

  async scheduled(event: { cron: string }, env: Env, ctx: Ctx) {
    const route = CRON_ROUTES[event.cron];
    if (!env.CRON_SECRET || !route) return;
    const url = `${(env.APP_URL || "https://attiregeeks.com").replace(/\/$/, "")}${route}`;
    const res = await handler.fetch(new Request(url, { headers: { authorization: `Bearer ${env.CRON_SECRET}` } }), env, ctx);
    console.log(route, res.status, await res.text());
  },
};

export default worker;
