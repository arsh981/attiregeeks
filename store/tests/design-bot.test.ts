import { readFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import { db, schema } from "@/db";
import { CATEGORIES } from "@/lib/design/categories";
import { metric, textWidth } from "@/lib/design/fonts";
import { designSvg, LAYOUTS, layoutsFor, pickLayout, W } from "@/lib/design/layouts";
import { PHRASES } from "@/lib/design/phrases";
import { renderDesignPng } from "@/lib/design/render";
import { resetDb } from "./helpers";

// --- Fakes for the Worker bindings: R2 in memory, and the render endpoint running resvg here. ---
const r2 = new Map<string, Uint8Array>();
const load = async (p: string) => new Uint8Array(await readFile(path.join("public", p)));
const MEDIA = {
  put: async (key: string, value: ArrayBuffer | Uint8Array) => void r2.set(key, value instanceof Uint8Array ? value : new Uint8Array(value)),
  get: async () => null,
};
const WORKER_SELF_REFERENCE = {
  fetch: async (req: Request) => {
    const { svg, width, key } = (await req.json()) as { svg: string; width: number; key: string };
    r2.set(key, await renderDesignPng(svg, { Resvg: Resvg as never, load, width: Math.min(width, 600) }));
    return Response.json({ key });
  },
};
vi.mock("@opennextjs/cloudflare", () => ({ getCloudflareContext: () => ({ env: { MEDIA, WORKER_SELF_REFERENCE } }) }));
const sent: { to: string[] | string; subject: string; text: string }[] = [];
vi.mock("@/server/email", () => ({ sendEmail: async (e: (typeof sent)[number]) => (sent.push(e), true) }));

const bot = await import("@/server/design-bot");

beforeAll(async () => {
  await initWasm(await readFile("node_modules/@resvg/resvg-wasm/index_bg.wasm"));
});

describe("design library and layouts", () => {
  it("has unique ids and about 100 phrases per category", () => {
    const ids = Object.values(PHRASES).flat().map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of CATEGORIES) expect(PHRASES[c.id].length).toBeGreaterThanOrEqual(95);
  });

  it("lays out every phrase in its chosen layout without overflowing the print area", () => {
    for (const c of CATEGORIES) {
      PHRASES[c.id].forEach((p, n) => {
        const layout = pickLayout(p, n, c.id);
        expect(layoutsFor(p, c.id)).toContain(layout);
        const { svg, height } = designSvg({ phrase: p, layout, ink: c.onDark, category: c.label, serial: n + 1 });
        expect(svg, p.id).not.toMatch(/NaN|undefined|Infinity/);
        expect(height, p.id).toBeLessThan(2400);
        // Every big headline line fits inside the 1800-unit width.
        for (const m of svg.matchAll(/<text x="([\d.]+)" y="[\d.]+" font-family="Anton" font-size="([\d.]+)"[^>]*text-anchor="middle"[^>]*>([^<]+)</g)) {
          const w = textWidth("anton", m[3].replace(/&amp;/g, "&"), Number(m[2]));
          expect(w, `${p.id} ${m[3]}`).toBeLessThanOrEqual(W * 0.9);
        }
      });
    }
  });

  it("keeps the faith verse layout out of gym and funny", () => {
    for (const p of PHRASES.gym) expect(layoutsFor(p, "gym")).not.toContain("verse");
    for (const p of PHRASES.funny) expect(layoutsFor(p, "funny")).not.toContain("verse");
  });

  it("renders a transparent PNG with the fonts and logo, in every layout", async () => {
    const p = PHRASES.motivational[1];
    for (const layout of LAYOUTS) {
      const { svg } = designSvg({ phrase: p, layout, ink: CATEGORIES[0].onLight, category: "Motivational", serial: 7, canvas: { width: 4500, height: 5400 } });
      const png = await renderDesignPng(svg, { Resvg: Resvg as never, load, width: 300 });
      expect([...png.slice(1, 4)].map((b) => String.fromCharCode(b)).join("")).toBe("PNG");
    }
    expect(metric("anton").capH).toBeGreaterThan(0.5);
  });
});

const extraViews = (key: string | null) => [
  { title: "Lifestyle 2", option: "Lifestyle 2", option_group: "Lifestyle", url: `https://printful.test/${key}-life.jpg` },
  { title: "Back", option: "Back", option_group: "Flat", url: `https://printful.test/${key}-back.jpg` },
  { title: "Front", option: "Front", option_group: "Flat", url: `https://printful.test/${key}-front.jpg` },
  { title: "Label inside", option: "Label inside", option_group: "Flat", url: `https://printful.test/${key}-label.jpg` },
];

describe("design bot", () => {
  const calls: { url: string; method: string; body?: unknown }[] = [];
  beforeEach(async () => {
    await resetDb();
    await db.delete(schema.designDrafts);
    await db.delete(schema.settings);
    await bot.saveBotSettings({ pauseAppliedAt: "2026-12-01T00:00:00Z", removeBots: { mode: "delete", at: "2026-12-01T00:00:00Z", done: "2026-12-01T00:00:00Z" } }); // not paused unless a test says so
    r2.clear();
    sent.length = 0;
    calls.length = 0;
    process.env.PRINTFUL_API_TOKEN = "pf_test";
    process.env.CRON_SECRET = "cron_test";
    process.env.BRIEFING_EMAILS = "owner@shop.test";
    let nextId = 500;
    let task = 0;
    vi.stubGlobal("fetch", async (input: string | URL | Request, init: RequestInit = {}) => {
      const url = String(input instanceof Request ? input.url : input);
      const method = init.method ?? "GET";
      const body = init.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url, method, body });
      const ok = (result: unknown) => Response.json({ code: 200, result });
      const u = new URL(url);
      if (u.pathname === "/products/71" || u.pathname === "/products/380")
        return ok({
          product: { type_name: u.pathname.endsWith("71") ? "T-Shirt" : "Hoodie", description: "Soft and light.", files: [{ type: "front_large" }, { type: "label_inside" }, { type: "label_inside_dtf" }] },
          variants: [
            { id: 1, color: "Black", color_code: "#0b0b0b", size: "M", in_stock: true },
            { id: 2, color: "Black", color_code: "#0b0b0b", size: "2XL", in_stock: true },
            { id: 3, color: "White", color_code: "#ffffff", size: "M", in_stock: true },
            { id: 4, color: "Gold", color_code: "#d4a017", size: "M", in_stock: true },
          ],
        });
      if (u.pathname.startsWith("/mockup-generator/printfiles/"))
        return ok({ printfiles: [{ printfile_id: 9, width: 4500, height: 5400, dpi: 300 }], variant_printfiles: [{ variant_id: 1, placements: { front_large: 9 } }], option_groups: ["Flat", "Lifestyle"], options: ["Front", "Back", "Label inside", "Left"] });
      if (u.pathname === "/store/products" && method === "POST") return ok({ id: ++nextId, external_id: body.sync_product.external_id, name: body.sync_product.name });
      if (u.pathname.startsWith("/store/products/") && method === "GET") {
        const created = calls.findLast((c) => c.url.endsWith("/store/products") && c.method === "POST")!.body as { sync_product: { name: string }; sync_variants: { variant_id: number; retail_price: string; files: unknown[] }[] };
        const names: Record<number, string> = { 1: "Black / M", 2: "Black / 2XL", 3: "White / M" };
        return ok({
          sync_product: { id: nextId, name: created.sync_product.name },
          sync_variants: created.sync_variants.map((v, i) => ({ id: 9000 + i, variant_id: v.variant_id, retail_price: v.retail_price, sku: null, name: `${created.sync_product.name} - ${names[v.variant_id]}`, files: v.files, options: [], product: { variant_id: v.variant_id, product_id: 71 } })),
        });
      }
      if (u.pathname.startsWith("/store/products/") && method === "DELETE") return ok({});
      if (u.pathname === "/orders/estimate-costs") return ok({ costs: { currency: "CAD", subtotal: 17.25, shipping: 6.49 } });
      if (u.pathname.startsWith("/mockup-generator/create-task/")) return ok({ task_key: `task-${++task}`, status: "pending" });
      if (u.pathname === "/mockup-generator/task")
        return ok({ status: "completed", mockups: [{ variant_ids: u.searchParams.get("task_key") === "task-1" ? [1] : [3], mockup_url: `https://printful.test/${u.searchParams.get("task_key")}.jpg`, extra: extraViews(u.searchParams.get("task_key")) }] });
      if (u.hostname === "printful.test") return new Response(new Uint8Array([0xff, 0xd8, 0xff]));
      return new Response("unexpected " + url, { status: 404 });
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.PRINTFUL_API_TOKEN;
  });

  it("waits until 17:00 UTC, then makes the day's hidden drafts evenly per category and emails once mockups are in", async () => {
    await bot.saveBotSettings({ perDay: 5 });
    expect(await bot.runDesignBot(new Date("2026-12-20T10:15:00Z"))).toEqual({ mockups: 0, costs: 0 });
    expect(await db.select().from(schema.designDrafts)).toHaveLength(0);

    const day = "2026-12-20";
    await bot.runDesignBot(new Date(`${day}T17:15:00Z`));
    expect(sent).toHaveLength(0); // mockups are started by the run, collected by the next one
    await bot.runDesignBot(new Date(`${day}T17:35:00Z`));
    const drafts = await db.select().from(schema.designDrafts);
    expect(drafts.every((d) => d.cost?.item === 17.25 && d.cost.currency === "CAD")).toBe(true);
    expect(drafts.map((d) => d.category).sort()).toEqual(CATEGORIES.map((c) => c.id).sort());
    expect(drafts.every((d) => d.status === "emailed")).toBe(true); // fake mockups complete at once
    expect(drafts.every((d) => d.garment === "tee")).toBe(true); // first phrase of each list

    const products = await db.select().from(schema.products);
    expect(products).toHaveLength(5);
    expect(products.every((p) => !p.visible)).toBe(true);
    const mot = products.find((p) => p.title.startsWith("Discipline Over Motivation"))!;
    expect(mot.title).toBe("Discipline Over Motivation T-Shirt");
    expect(mot.tags).toContain("motivational-t-shirts");
    expect(mot.images[0]).toMatch(/^\/uploads\/designs\/2026-12-20\/mot-001-mockup-\w+-1-[a-z-]+\.jpg$/);
    expect(mot.descriptionHtml).toContain("Motivation comes and goes");

    // Print files: light ink for Black, dark ink for White/Gold; label added; prices default with a 2XL surcharge.
    const create = calls.find((c) => c.url.endsWith("/store/products") && c.method === "POST")!.body as { sync_variants: { variant_id: number; retail_price: string; files: { type: string; url?: string; id?: number }[] }[] };
    const black = create.sync_variants.find((v) => v.variant_id === 1)!;
    const white = create.sync_variants.find((v) => v.variant_id === 3)!;
    expect(black.files[0]).toMatchObject({ type: "front_large", url: expect.stringMatching(/-dark\.png$/) });
    expect(white.files[0].url).toMatch(/-light\.png$/);
    expect(black.files.some((f) => f.type === "label_inside" && !!f.id)).toBe(true);
    const price = (id: number) => create.sync_variants.find((v) => v.variant_id === id)!.retail_price;
    expect(Number(price(2)) - Number(price(1))).toBeCloseTo(3);
    expect([...r2.keys()].filter((k) => k.endsWith(".png") && !k.includes("-detail")).length).toBe(10);

    expect(sent).toHaveLength(1);
    expect(sent[0].to).toEqual(["owner@shop.test"]);
    expect(sent[0].text).toContain("Approve all 5: https://shop.test/designs/review?d=");
    expect(sent[0].text).toContain("Image: https://shop.test/uploads/designs/");

    // Runs later that day change nothing and don't email again.
    await bot.runDesignBot(new Date(`${day}T18:15:00Z`));
    expect(await db.select().from(schema.designDrafts)).toHaveLength(5);
    expect(sent).toHaveLength(1);

    // Next day uses the next phrase in each list, on a hoodie.
    await bot.runDesignBot(new Date("2026-12-21T17:15:00Z"));
    const next = await db.select().from(schema.designDrafts).where(eq(schema.designDrafts.day, "2026-12-21"));
    const mot2 = next.find((d) => d.category === "motivational")!;
    expect(mot2.phraseId).toBe("mot-002");
    expect(mot2.garment).toBe("hoodie");
  });

  it("approves and skips only with a valid signed link", async () => {
    await bot.saveBotSettings({ perDay: 5 });
    await bot.runDesignBot(new Date("2026-12-20T17:15:00Z"));
    const [a, b] = await db.select().from(schema.designDrafts);
    const url = new URL(await bot.reviewUrl([a.id, b.id], "approve"));
    const ids = url.searchParams.get("d")!;
    expect(await bot.checkReviewToken(ids, "approve", url.searchParams.get("t")!)).toBe(true);
    expect(await bot.checkReviewToken(ids, "skip", url.searchParams.get("t")!)).toBe(false);
    expect(await bot.checkReviewToken(a.id, "approve", url.searchParams.get("t")!)).toBe(false);

    expect(await bot.decideDraft(a, "approve")).toBe("approved");
    const [pa] = await db.select().from(schema.products).where(eq(schema.products.id, a.productId!));
    expect(pa.visible).toBe(true);

    // Approved before its mockups came back: the next run still fills in the pictures and keeps it live.
    await db.update(schema.products).set({ images: [] }).where(eq(schema.products.id, a.productId!));
    await bot.runDesignBot(new Date("2026-12-20T17:35:00Z"));
    const [pa2] = await db.select().from(schema.products).where(eq(schema.products.id, a.productId!));
    expect(pa2.images.length).toBeGreaterThan(0);
    expect((await bot.draftsByIds([a.id]))[0].status).toBe("approved");

    expect(await bot.decideDraft(b, "skip")).toBe("skipped");
    expect(await db.select().from(schema.products).where(eq(schema.products.id, b.productId!))).toHaveLength(0);
    expect(calls.some((c) => c.method === "DELETE" && c.url.endsWith(`/store/products/${b.printfulProductId}`))).toBe(true);
    // Deciding again does nothing.
    const [b2] = await bot.draftsByIds([b.id]);
    expect(await bot.decideDraft(b2, "approve")).toBe("skipped");
  });

  it("makes 50 a day by default in batches (10 per category), emails one digest, and says when the library runs out", async () => {
    process.env.DESIGN_BOT_MOCKUPS_PER_RUN = "100";
    const day = "2026-12-20";
    for (const t of ["17:00", "17:20", "17:40"]) await bot.runDesignBot(new Date(`${day}T${t}:00Z`));
    expect(await db.select().from(schema.designDrafts)).toHaveLength(45);
    expect(sent).toHaveLength(0); // not complete yet
    await bot.runDesignBot(new Date(`${day}T18:00:00Z`));
    await bot.runDesignBot(new Date(`${day}T18:10:00Z`)); // the last batch's mockups
    const drafts = await db.select().from(schema.designDrafts);
    expect(drafts).toHaveLength(50);
    for (const c of CATEGORIES) {
      const mine = drafts.filter((d) => d.category === c.id);
      expect(mine).toHaveLength(10);
      expect(mine.filter((d) => d.garment === "tee")).toHaveLength(5);
    }
    expect(sent).toHaveLength(1);
    expect(sent[0].subject).toBe("Today's new designs (50)");
    expect(sent[0].text).toContain("Review designs: https://shop.test/admin/designs");
    expect(sent[0].text).toContain("Approve all 50:");
    await bot.runDesignBot(new Date(`${day}T18:20:00Z`));
    expect(await db.select().from(schema.designDrafts)).toHaveLength(50);

    expect(await bot.approveAllWaiting("faith")).toBe(10);
    expect(await bot.approveAllWaiting()).toBe(40);
    expect((await db.select().from(schema.products)).every((p) => p.visible)).toBe(true);

    // Pretend the rest of the library is used: one "used up" email, once.
    const used = new Set(drafts.map((d) => d.phraseId));
    const rest = Object.values(PHRASES).flat().filter((p) => !used.has(p.id));
    for (let i = 0; i < rest.length; i += 10)
      await db.insert(schema.designDrafts).values(rest.slice(i, i + 10).map((p, j) => ({ day: "2026-12-01", category: "funny", phraseId: p.id, layout: "stack", garment: "tee" as const, serial: 100 + i + j, status: "skipped" as const })));
    await bot.runDesignBot(new Date("2026-12-21T17:00:00Z"));
    await bot.runDesignBot(new Date("2026-12-21T17:20:00Z"));
    expect(sent.filter((e) => e.subject === "The design library is used up")).toHaveLength(1);
    delete process.env.DESIGN_BOT_MOCKUPS_PER_RUN;
  }, 120_000);

  it("shows Printful's cost and lets the owner set prices", async () => {
    await bot.saveBotSettings({ perDay: 5 });
    await bot.runDesignBot(new Date("2026-12-20T17:15:00Z"));
    const [d] = await db.select().from(schema.designDrafts).where(eq(schema.designDrafts.garment, "tee"));
    expect(d.cost).toEqual({ currency: "CAD", item: 17.25, shipping: 6.49 });
    expect(calls.some((c) => c.url.endsWith("/orders/estimate-costs"))).toBe(true);

    const prices = async () => (await db.select().from(schema.variants).where(eq(schema.variants.productId, d.productId!))).map((v) => v.priceCents).sort((a, b) => a - b);
    const before = await prices();
    await bot.setDraftPrice(d, 2999);
    const after = await prices();
    expect(after[0]).toBe(2999);
    expect(after[after.length - 1] - after[0]).toBe(before[before.length - 1] - before[0]); // 2XL keeps its extra

    expect(await bot.setDesignPrices({ teePrice: 3999 })).toBe(5);
    expect((await prices())[0]).toBe(3999);
    expect((await bot.botSettings()).teePrice).toBe(3999);
    expect((await bot.draftsForAdmin()).find((x) => x.id === d.id)!.priceCents).toBe(3999);
  });

  it("shows mockup style samples, uses the chosen views and redoes existing photos", async () => {
    await bot.saveBotSettings({ perDay: 5 });
    await bot.runDesignBot(new Date("2026-12-20T17:15:00Z"));
    await bot.runDesignBot(new Date("2026-12-20T17:35:00Z"));
    calls.length = 0;
    await bot.startStyleSamples();
    const sampleTask = calls.find((c) => c.url.includes("/mockup-generator/create-task/"))!.body as { option_groups: string[]; variant_ids: number[] };
    expect(sampleTask.option_groups).toEqual(["Flat", "Lifestyle"]);
    expect(sampleTask.variant_ids).toHaveLength(1);
    expect(await bot.collectStyleSamples()).toBe(false);
    const tee = (await bot.botSettings()).styleSamples!.tee!;
    expect(tee.images!.map((i) => i.option)).toEqual(["Lifestyle 2", "Back", "Front", "Label inside"]);
    expect(tee.images![0].url).toMatch(/^\/uploads\/designs\/styles\/tee-/);

    await expect(bot.setMockupView("tee", "add", { group: "Flat", option: "Back" })).rejects.toThrow(/main photo first/);
    await bot.setMockupView("tee", "main", { group: "Lifestyle", option: "Lifestyle 2" });
    await bot.setMockupView("tee", "add", { group: "Flat", option: "Back" });
    expect(await bot.redoPhotos("tee")).toBeGreaterThan(0);
    calls.length = 0;
    await bot.runDesignBot(new Date("2026-12-27T17:55:00Z")); // a week later: still re-photographed
    const redo = calls.find((c) => c.url.includes("/mockup-generator/create-task/71"))!.body as { option_groups: string[]; options: string[]; files: { placement: string }[] };
    expect(redo.option_groups).toEqual(["Lifestyle", "Flat"]);
    expect(redo.options).toEqual(["Lifestyle 2", "Back"]);
    expect(redo.files.map((f) => f.placement)).toEqual(["front_large", "label_inside"]); // our logo on the label shows in the photos
    const [d] = await db.select().from(schema.designDrafts).where(eq(schema.designDrafts.garment, "tee"));
    const [p] = await db.select().from(schema.products).where(eq(schema.products.id, d.productId!));
    expect(p.images.length).toBeGreaterThan(0); // old photos stay up meanwhile
    await bot.runDesignBot(new Date("2026-12-27T18:15:00Z"));
    const [after] = await db.select().from(schema.designDrafts).where(eq(schema.designDrafts.id, d.id));
    expect(after.error).toBeNull();
    const [p2] = await db.select().from(schema.products).where(eq(schema.products.id, d.productId!));
    expect(p2.images.filter((u) => u.includes("-mockup-"))).toHaveLength(4); // main photo per ink (dark, light) + each ink's back view
  });

  it("takes sharp photos of the front, back and label by default, and redoes old photos once", async () => {
    await bot.saveBotSettings({ perDay: 5 });
    await bot.runDesignBot(new Date("2026-12-20T17:15:00Z"));
    const task = calls.find((c) => c.url.includes("/mockup-generator/create-task/"))!.body as { width: number; option_groups: string[]; options: string[] };
    expect(task.width).toBe(2000);
    expect(task.option_groups).toEqual(["Lifestyle", "Flat"]);
    expect(task.options).toEqual(["Front", "Back", "Label inside"]);
    calls.length = 0;
    await bot.runDesignBot(new Date("2026-12-20T17:35:00Z"));
    const fetched = calls.filter((c) => c.url.startsWith("https://printful.test/")).map((c) => c.url.replace(/.*task-\d+/, ""));
    expect(fetched).toEqual(expect.arrayContaining(["-front.jpg", "-back.jpg", "-label.jpg"]));
    expect(fetched).not.toContain(".jpg"); // the old default photo isn't used when a front view came back
    expect((await bot.botSettings()).photosV3At).toBeTruthy();
  });

  it("asks for simpler photos when Printful fails the task", async () => {
    await bot.saveBotSettings({ perDay: 5 });
    const realFetch = globalThis.fetch;
    let failing = true;
    vi.stubGlobal("fetch", async (input: string | URL | Request, init: RequestInit = {}) => {
      const url = String(input instanceof Request ? input.url : input);
      if (failing && url.includes("/mockup-generator/task")) return Response.json({ code: 200, result: { status: "failed", error: "Bad options" } });
      return realFetch(input, init);
    });
    await bot.runDesignBot(new Date("2026-12-20T17:15:00Z"));
    await bot.runDesignBot(new Date("2026-12-20T17:35:00Z"));
    let [d] = await db.select().from(schema.designDrafts).where(eq(schema.designDrafts.garment, "tee"));
    expect(d.error).toBe("Retrying photos without the label picture");
    calls.length = 0;
    await bot.runDesignBot(new Date("2026-12-20T17:55:00Z"));
    const second = calls.find((c) => c.url.includes("/mockup-generator/create-task/71"))!.body as { files: { placement: string }[]; options?: string[] };
    expect(second.files.map((f) => f.placement)).toEqual(["front_large"]);
    expect(second.options).toBeDefined();
    await bot.runDesignBot(new Date("2026-12-20T18:15:00Z"));
    [d] = await db.select().from(schema.designDrafts).where(eq(schema.designDrafts.id, d.id));
    expect(d.error).toBe("Retrying photos in Printful's basic style");
    calls.length = 0;
    failing = false;
    await bot.runDesignBot(new Date("2026-12-20T18:35:00Z"));
    const third = calls.find((c) => c.url.includes("/mockup-generator/create-task/71"))!.body as { options?: string[]; width: number };
    expect(third.options).toBeUndefined();
    expect(third.width).toBe(2000);
    await bot.runDesignBot(new Date("2026-12-20T18:55:00Z"));
    [d] = await db.select().from(schema.designDrafts).where(eq(schema.designDrafts.id, d.id));
    expect(d.error).toBeNull();
    expect(d.status).not.toBe("draft");
  });

  it("adds sharp artwork close-ups to live designs and keeps them when photos are redone", async () => {
    await bot.saveBotSettings({ perDay: 5 });
    await bot.runDesignBot(new Date("2026-12-20T17:15:00Z"));
    await bot.runDesignBot(new Date("2026-12-20T17:35:00Z"));
    const [d] = await db.select().from(schema.designDrafts).where(eq(schema.designDrafts.garment, "tee"));
    let [p] = await db.select().from(schema.products).where(eq(schema.products.id, d.productId!));
    const details = p.images.filter((u) => u.includes("-detail"));
    expect(details).toEqual([`/uploads/designs/2026-12-20/${d.phraseId}-dark-detail.png`, `/uploads/designs/2026-12-20/${d.phraseId}-light-detail.png`]);
    expect(r2.has(`designs/2026-12-20/${d.phraseId}-dark-detail.png`)).toBe(true);
    await bot.redoPhotos("tee");
    await bot.runDesignBot(new Date("2026-12-20T17:55:00Z"));
    await bot.runDesignBot(new Date("2026-12-20T18:15:00Z"));
    [p] = await db.select().from(schema.products).where(eq(schema.products.id, d.productId!));
    expect(p.images.filter((u) => u.includes("-detail"))).toEqual(details);
  });

  it("treats Printful's rate limit as a pause, not a failed design", async () => {
    await bot.saveBotSettings({ perDay: 5 });
    const realFetch = globalThis.fetch;
    let limited = true;
    vi.stubGlobal("fetch", async (input: string | URL | Request, init: RequestInit = {}) => {
      const url = String(input instanceof Request ? input.url : input);
      if (limited && url.endsWith("/store/products") && init.method === "POST")
        return Response.json({ code: 429, error: { message: "You've recently sent too many requests. Please try again after 57 seconds." } }, { status: 429 });
      return realFetch(input, init);
    });
    await bot.runDesignBot(new Date("2026-12-20T17:15:00Z"));
    expect(await db.select().from(schema.designDrafts)).toHaveLength(0); // nothing marked failed, phrases free again
    // An old failure from the rate limit is cleared and made again.
    await db.insert(schema.designDrafts).values({ day: "2026-12-20", category: "faith", phraseId: "fai-099", layout: "verse", garment: "tee", serial: 99, status: "failed", error: "You've recently sent too many requests. Please try again after 57 seconds." });
    limited = false;
    await bot.runDesignBot(new Date("2026-12-20T17:35:00Z"));
    const rows = await db.select().from(schema.designDrafts);
    expect(rows.some((d) => d.status === "failed")).toBe(false);
    expect(rows.length).toBe(5);
  });

  it("pauses new designs once (Arsh, Dec 24) and resumes from the admin setting", async () => {
    await db.delete(schema.settings);
    await bot.saveBotSettings({ perDay: 5, removeBots: { mode: "delete", at: "x", done: "x" } });
    expect(await bot.runDesignBot(new Date("2026-12-20T17:15:00Z"))).toMatchObject({ paused: true });
    expect(await db.select().from(schema.designDrafts)).toHaveLength(0);
    await bot.saveBotSettings({ paused: false });
    await bot.runDesignBot(new Date("2026-12-20T17:35:00Z"));
    expect(await db.select().from(schema.designDrafts)).toHaveLength(5);
  });

  it("removes all bot products: hide keeps them in Printful, delete removes them everywhere", async () => {
    await bot.saveBotSettings({ perDay: 5 });
    await bot.runDesignBot(new Date("2026-12-20T17:15:00Z"));
    await bot.approveAllWaiting();
    const productIds = (await db.select().from(schema.designDrafts)).map((d) => d.productId!);
    expect(await bot.removeBotProducts("hide")).toEqual({ left: 0, kept: [] });
    const hidden = await db.select().from(schema.products).where(inArray(schema.products.id, productIds));
    expect(hidden).toHaveLength(5);
    expect(hidden.every((p) => !p.visible)).toBe(true);
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);

    await db.update(schema.designDrafts).set({ status: "approved" });
    calls.length = 0;
    expect((await bot.removeBotProducts("delete", 3)).left).toBe(2);
    expect((await bot.removeBotProducts("delete", 3)).left).toBe(0);
    expect(await db.select().from(schema.products).where(inArray(schema.products.id, productIds))).toHaveLength(0);
    expect(calls.filter((c) => c.method === "DELETE")).toHaveLength(5);
  });

  it("deletes every bot product once (Arsh chose delete, Dec 24) and stays paused", async () => {
    await bot.saveBotSettings({ perDay: 5 });
    await bot.runDesignBot(new Date("2026-12-20T17:15:00Z"));
    await bot.approveAllWaiting();
    await db.delete(schema.settings);
    await bot.saveBotSettings({ pauseAppliedAt: "x" });
    expect(await bot.runDesignBot(new Date("2026-12-24T07:00:00Z"))).toMatchObject({ removed: { mode: "delete", left: 0, kept: 0 } });
    expect((await db.select().from(schema.designDrafts)).every((d) => d.status === "skipped" && !d.productId)).toBe(true);
    expect((await bot.botSettings()).paused).toBe(true);
    expect((await bot.botSettings()).removeBots?.done).toBeTruthy();
    // Later runs don't delete again or make new designs.
    expect(await bot.runDesignBot(new Date("2026-12-24T07:20:00Z"))).toMatchObject({ paused: true });
    expect((await db.select().from(schema.designDrafts)).filter((d) => d.status !== "skipped")).toHaveLength(0);
  });

  it("is off with DESIGN_BOT=0", async () => {
    process.env.DESIGN_BOT = "0";
    expect(await bot.runDesignBot(new Date("2026-12-20T17:15:00Z"))).toEqual({ skipped: "off" });
    delete process.env.DESIGN_BOT;
  });
});

describe("design bot print files", () => {
  it("uses the DTG inside label next to a DTG front, and none when the blank has no label", async () => {
    const { designFiles } = await import("@/server/design-bot");
    const files = { dark: "https://x/d.png", light: "https://x/l.png" };
    const dark = designFiles({ placement: "front", labelType: "label_inside" }, { dark: true }, files);
    expect(dark).toEqual([{ type: "front", url: files.dark }, { type: "label_inside", id: expect.any(Number) }]);
    expect(dark.some((f) => f.type === "label_inside_dtf")).toBe(false);
    expect(designFiles({ placement: "front", labelType: null }, { dark: false }, files)).toEqual([{ type: "front", url: files.light }]);
    expect(designFiles({ placement: "front", labelType: "label_inside" }, { dark: false }, files, false)).toHaveLength(1);
  });
});

describe("design placement", () => {
  it("sits short hoodie art lower than its top limit and fills more width", async () => {
    const { designSvg } = await import("@/lib/design/layouts");
    const { PHRASES } = await import("@/lib/design/phrases");
    const { PLACEMENT } = await import("@/server/design-bot");
    const phrase = PHRASES.motivational.find((p) => !p.h.includes("|"))!;
    const canvas = { width: 1800, height: 1800 };
    const t = (svg: string) => svg.match(/translate\(([-\d.]+) ([-\d.]+)\) scale\(([\d.]+)\)/)!.slice(1).map(Number);
    const [, topY, s] = t(designSvg({ phrase, layout: "script", ink: { ink: "#fff", accent: "#f00", logo: "white" }, category: "Motivational", serial: 1, canvas, ...PLACEMENT.hoodie }).svg);
    const [, flushY] = t(designSvg({ phrase, layout: "script", ink: { ink: "#fff", accent: "#f00", logo: "white" }, category: "Motivational", serial: 1, canvas, ...PLACEMENT.hoodie, valign: 0 }).svg);
    expect(topY).toBeGreaterThan(flushY); // centred lower, not stuck under the hood
    expect(s).toBeGreaterThan(0.85);
  });
});
