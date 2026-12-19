import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { and, count, desc, eq, gte, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { CATEGORIES, category as findCategory, type Category } from "@/lib/design/categories";
import { designSvg, pickLayout, type Ink, type Phrase } from "@/lib/design/layouts";
import { findPhrase, PHRASES } from "@/lib/design/phrases";
import { slugify } from "@/lib/money";
import { appUrl, ownerEmails } from "./config";
import { sendEmail } from "./email";
import { mediaBucket } from "./media";
import { isDarkGarment, orderableFiles, printful, printfulEnabled, getStoreProduct, type PrintfulStoreVariant } from "./printful";
import { pickProductType, variantOptions } from "./printful-sync";

/**
 * The daily design bot. Every day after 17:00 UTC (9 AM Vancouver in winter) it
 * makes one new typography design per category from the curated phrase library,
 * creates it as a Printful product and a HIDDEN shop product, fetches Printful
 * mockups, then emails the owner one preview with Approve / Skip links.
 * Nothing goes live until the owner approves. DESIGN_BOT=0 switches it off.
 */

export type Draft = typeof schema.designDrafts.$inferSelect;
type Garment = "tee" | "hoodie";

const RUN_HOUR_UTC = () => {
  const h = Number(process.env.DESIGN_BOT_HOUR_UTC);
  return Number.isInteger(h) && h >= 0 && h <= 23 ? h : 17;
};
/** If mockups take longer than this, the email goes out anyway (with the flat artwork). */
const EMAIL_AFTER_MS = 3 * 60 * 60 * 1000;

export function designBotEnabled() {
  return process.env.DESIGN_BOT !== "0" && printfulEnabled();
}

function recipients() {
  const list = (process.env.DESIGN_BOT_EMAILS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return list.length ? list : ownerEmails();
}

const dayOf = (d: Date) => d.toISOString().slice(0, 10);
/** Tees and hoodies take turns by day. */
export const garmentFor = (day: string): Garment => (Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000) % 2 === 0 ? "tee" : "hoodie");
const GARMENT_LABEL: Record<Garment, string> = { tee: "T-Shirt", hoodie: "Hoodie" };

/** Title case a headline: "SLOW PROGRESS|IS STILL|PROGRESS" → "Slow Progress Is Still Progress". */
export function phraseTitle(p: Phrase) {
  return p.h
    .split("|")
    .join(" ")
    .split(/\s+/)
    .map((w) => (w.length > 1 && w === w.toUpperCase() && /[A-Z]/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
}

export const productTitle = (p: Phrase, g: Garment) => `${phraseTitle(p)} ${GARMENT_LABEL[g]}`;

// ---- Review links ---------------------------------------------------------

function secret() {
  return process.env.DESIGN_BOT_SECRET || process.env.CRON_SECRET || "";
}

async function hmac(data: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret()), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data)));
  return [...sig.slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export type ReviewAction = "approve" | "skip";
/** `ids` is one draft id, or several joined with "." for "approve all". */
export async function reviewToken(ids: string, action: ReviewAction) {
  return hmac(`design-review:${ids}:${action}`);
}

export async function checkReviewToken(ids: string, action: ReviewAction, token: string) {
  if (!secret() || !token) return false;
  const want = await reviewToken(ids, action);
  if (want.length !== token.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ token.charCodeAt(i);
  return diff === 0;
}

export async function reviewUrl(ids: string[], action: ReviewAction) {
  const joined = ids.join(".");
  return appUrl(`/designs/review?d=${joined}&a=${action}&t=${await reviewToken(joined, action)}`);
}

// ---- Printful blanks ------------------------------------------------------

type CatalogVariant = { id: number; color: string | null; color_code: string | null; size: string | null; in_stock?: boolean; availability_status?: { status: string }[] };
type Blank = {
  garment: Garment;
  productId: number;
  typeName: string;
  description: string;
  placement: string;
  printfile: { width: number; height: number; dpi: number };
  variants: { id: number; color: string; size: string; dark: boolean }[];
};

const DEFAULT_PRODUCT: Record<Garment, number> = { tee: 71, hoodie: 380 }; // Bella+Canvas 3001, Cotton Heritage M2580 (the shop's current blanks)
const DEFAULT_COLOURS = ["Black", "White", "Navy", "Navy Blazer", "Maroon", "Heather Dust", "Soft Cream", "Bone"];

function luminanceDark(hex: string | null | undefined) {
  const m = hex?.match(/^#?([0-9a-f]{6})$/i);
  if (!m) return null;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.5;
}

export async function loadBlank(garment: Garment): Promise<Blank> {
  const envId = Number(process.env[garment === "tee" ? "DESIGN_BOT_TEE_PRODUCT" : "DESIGN_BOT_HOODIE_PRODUCT"]);
  const productId = Number.isInteger(envId) && envId > 0 ? envId : DEFAULT_PRODUCT[garment];
  const catalog = await printful<{ product: { type_name?: string; description?: string; files?: { type: string }[] }; variants: CatalogVariant[] }>(`/products/${productId}`);
  const types = (catalog.product.files ?? []).map((f) => f.type);
  const placement = ["front_large", "front", "default"].find((t) => types.includes(t)) ?? "front";
  const pf = await printful<{ printfiles: { printfile_id: number; width: number; height: number; dpi: number }[]; variant_printfiles: { variant_id: number; placements: Record<string, number> }[] }>(
    `/mockup-generator/printfiles/${productId}`,
  );
  const pfId = pf.variant_printfiles.find((v) => v.placements[placement])?.placements[placement];
  const printfile = pf.printfiles.find((p) => p.printfile_id === pfId) ?? pf.printfiles[0];
  if (!printfile) throw new Error(`No print file size for Printful product ${productId}`);

  const wanted = (process.env.DESIGN_BOT_COLORS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const prefs = wanted.length ? wanted : DEFAULT_COLOURS;
  const usable = catalog.variants.filter((v) => v.color && v.size && v.in_stock !== false);
  const colours = [...new Set(usable.map((v) => v.color!))];
  let chosen = prefs.filter((c) => colours.includes(c)).slice(0, 4);
  if (chosen.length < 2) chosen = [...new Set([...chosen, ...colours.slice(0, 2)])];
  const variants = usable
    .filter((v) => chosen.includes(v.color!))
    .sort((a, b) => chosen.indexOf(a.color!) - chosen.indexOf(b.color!))
    .map((v) => ({ id: v.id, color: v.color!, size: v.size!, dark: luminanceDark(v.color_code) ?? isDarkGarment(v.color) }));
  if (!variants.length) throw new Error(`No colours to use on Printful product ${productId}`);
  return { garment, productId, typeName: catalog.product.type_name ?? GARMENT_LABEL[garment], description: catalog.product.description ?? "", placement, printfile, variants };
}

/** Same price the shop already charges for that exact blank, size and colour; else a sensible default. */
async function pricesFor(blank: Blank) {
  const ids = blank.variants.map((v) => v.id);
  const rows = await db
    .select({ v: schema.variants.printfulVariantId, price: schema.variants.priceCents })
    .from(schema.variants)
    .where(inArray(schema.variants.printfulVariantId, ids));
  const known = new Map<number, number>();
  for (const r of rows) if (r.v && r.price > 0) known.set(r.v, Math.max(known.get(r.v) ?? 0, r.price));
  const base = blank.garment === "tee" ? 3499 : 6999;
  const extra = (size: string) => (/^(4|5|6)XL$/i.test(size) ? 700 : /^3XL$/i.test(size) ? 500 : /^(2XL|XXL)$/i.test(size) ? 300 : 0);
  return new Map(blank.variants.map((v) => [v.id, known.get(v.id) ?? base + extra(v.size)]));
}

// ---- Rendering ------------------------------------------------------------

/** Renders the print file in the Worker (resvg) and stores it in R2; returns its public URL. */
async function renderToR2(svg: string, width: number, key: string) {
  const env = getCloudflareContext().env as unknown as { WORKER_SELF_REFERENCE?: { fetch(r: Request): Promise<Response> } };
  if (!env.WORKER_SELF_REFERENCE) throw new Error("WORKER_SELF_REFERENCE binding missing");
  const res = await env.WORKER_SELF_REFERENCE.fetch(
    new Request(appUrl("/_internal/design-render"), {
      method: "POST",
      headers: { authorization: `Bearer ${process.env.CRON_SECRET}`, "content-type": "application/json" },
      body: JSON.stringify({ svg, width, key }),
    }),
  );
  if (!res.ok) throw new Error(`Rendering failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
  return appUrl(`/uploads/${key}`);
}

// ---- Making drafts --------------------------------------------------------

/** The next phrase in a category's list that has never been used. */
export function nextPhrase(cat: Category, used: Set<string>) {
  return PHRASES[cat.id].find((p) => !used.has(p.id)) ?? null;
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

export function descriptionHtml(p: Phrase, cat: Category, blankDescription: string) {
  const meaning = `<p><strong>${escapeHtml(phraseTitle(p))}.</strong> ${escapeHtml(p.m)}${p.r ? ` <em>(${escapeHtml(p.r)})</em>` : ""}</p>`;
  const story = `<p>A ${escapeHtml(cat.label.toLowerCase())} design from AttireGeeks, set in clean typography and signed "Believe in God". Each one is made to order just for you, designed in BC and shipped worldwide.</p>`;
  const blank = blankDescription
    .split(/\n\s*\n/)
    .map((x) => x.trim())
    .filter(Boolean)
    .map((x) => `<p>${escapeHtml(x).replace(/\n/g, "<br>")}</p>`)
    .join("");
  return meaning + story + blank;
}

async function createDraft(cat: Category, day: string, garment: Garment, blank: Blank, used: Set<string>, serial: number) {
  const phrase = nextPhrase(cat, used);
  if (!phrase) throw new Error(`The ${cat.label} phrase list is used up. Add more phrases to keep this category going.`);
  used.add(phrase.id);
  const layout = pickLayout(phrase, serial + CATEGORIES.indexOf(cat), cat.id);
  const [draft] = await db.insert(schema.designDrafts).values({ day, category: cat.id, phraseId: phrase.id, layout, garment, serial }).returning();

  try {
    // Print files: light ink for dark garments, dark ink for light ones. 150 dpi keeps the PNG inside Worker memory.
    const { printfile } = blank;
    const width = Math.min(2400, Math.round((printfile.width * 150) / (printfile.dpi || 150)));
    const files: { dark?: string; light?: string } = {};
    for (const shade of ["dark", "light"] as const) {
      if (!blank.variants.some((v) => v.dark === (shade === "dark"))) continue;
      const ink: Ink = shade === "dark" ? cat.onDark : cat.onLight;
      const { svg } = designSvg({ phrase, layout, ink, category: cat.label, serial, canvas: printfile, maxWidth: garment === "hoodie" ? 0.72 : 0.78 });
      files[shade] = await renderToR2(svg, width, `designs/${day}/${phrase.id}-${shade}.png`);
    }

    const title = productTitle(phrase, garment);
    const prices = await pricesFor(blank);
    const created = await printful<{ id: number }>("/store/products", {
      method: "POST",
      body: {
        sync_product: { external_id: `design-${draft.id}`, name: title },
        sync_variants: blank.variants.map((v) => ({
          external_id: `design-${draft.id}-${v.id}`,
          variant_id: v.id,
          retail_price: (prices.get(v.id)! / 100).toFixed(2),
          files: orderableFiles([{ type: blank.placement, url: v.dark ? files.dark : files.light }, { type: "label_inside_dtf" }], v.color).map((f) => ({
            ...(f.id ? { id: f.id } : { url: f.url }),
            type: f.type,
            ...(f.options?.length ? { options: f.options } : {}),
          })),
        })),
      },
    });
    const { sync_variants } = await getStoreProduct(created.id);
    const productId = await addHiddenProduct({ phrase, cat, garment, blank, title, syncId: created.id, syncVariants: sync_variants });
    const mockupTask = await startMockups(blank, files).catch((e) => {
      console.error("mockup task failed", e);
      return null;
    });
    await db
      .update(schema.designDrafts)
      .set({ files, productId, printfulProductId: String(created.id), mockupTask, status: mockupTask ? "draft" : "ready" })
      .where(eq(schema.designDrafts.id, draft.id));
  } catch (e) {
    await db
      .update(schema.designDrafts)
      .set({ status: "failed", error: e instanceof Error ? e.message : String(e) })
      .where(eq(schema.designDrafts.id, draft.id));
    throw e;
  }
}

async function addHiddenProduct(input: { phrase: Phrase; cat: Category; garment: Garment; blank: Blank; title: string; syncId: number; syncVariants: PrintfulStoreVariant[] }) {
  const { phrase, cat, garment, blank, title, syncId, syncVariants } = input;
  const types = (await db.selectDistinct({ t: schema.products.productType }).from(schema.products)).map((r) => r.t).filter(Boolean);
  const base = slugify(title) || `design-${syncId}`;
  let handle = base;
  for (let n = 2; (await db.select({ id: schema.products.id }).from(schema.products).where(eq(schema.products.handle, handle))).length; n++) handle = `${base}-${n}`;
  const productId = crypto.randomUUID();
  const live = syncVariants.filter((v) => !v.is_ignored);
  const opts = live.map((v) => variantOptions(v, title));
  await db.batch([
    db.insert(schema.products).values({
      id: productId,
      handle,
      title,
      descriptionHtml: descriptionHtml(phrase, cat, blank.description),
      productType: pickProductType(blank.typeName, types),
      tags: [cat.collections[garment], cat.label, "design-bot"],
      images: [],
      optionNames: ["Color", "Size"],
      brand: "attire",
      fulfillment: "printful",
      visible: false,
      sortOrder: 0,
      printfulSyncProductId: String(syncId),
    }),
    ...live.map((v, i) =>
      db.insert(schema.variants).values({
        productId,
        title: [opts[i].color ?? "", opts[i].size ?? ""].join(" / "),
        options: [opts[i].color ?? "", opts[i].size ?? ""],
        priceCents: Math.round(Number(v.retail_price) * 100),
        sku: v.sku || null,
        imageUrl: null,
        available: true,
        position: i + 1,
        printfulVariantId: v.variant_id,
        printfulSyncVariantId: String(v.id),
        printfulFiles: v.files.filter((f) => f.type !== "preview").map((f) => (f.url ? { type: f.type, url: f.url } : { type: f.type, id: f.id })),
        printfulOptions: v.options ?? [],
      }),
    ),
  ]);
  return productId;
}

// ---- Mockups ----------------------------------------------------------------

/** One Printful mockup task per ink (one variant per colour). Returns "task1,task2". */
async function startMockups(blank: Blank, files: { dark?: string; light?: string }) {
  const keys: string[] = [];
  const { width, height } = blank.printfile;
  for (const shade of ["dark", "light"] as const) {
    const url = files[shade];
    if (!url) continue;
    const perColour = new Map<string, number>();
    for (const v of blank.variants) if (v.dark === (shade === "dark") && !perColour.has(v.color)) perColour.set(v.color, v.id);
    const task = await printful<{ task_key: string }>(`/mockup-generator/create-task/${blank.productId}`, {
      method: "POST",
      body: {
        variant_ids: [...perColour.values()],
        format: "jpg",
        files: [{ placement: blank.placement, image_url: url, position: { area_width: width, area_height: height, width, height, top: 0, left: 0 } }],
      },
    });
    keys.push(task.task_key);
  }
  return keys.join(",") || null;
}

/** Checks a draft's mockup tasks; when done, copies the pictures to R2 and puts them on the product. */
async function collectMockups(d: Draft) {
  if (!d.mockupTask || !d.productId) return false;
  const results = [];
  for (const key of d.mockupTask.split(",")) {
    const t = await printful<{ status: string; error?: string; mockups?: { variant_ids: number[]; mockup_url: string }[] }>(`/mockup-generator/task?task_key=${encodeURIComponent(key)}`);
    if (t.status === "pending") return false;
    if (t.status !== "completed") throw new Error(`Mockups failed: ${t.error ?? t.status}`);
    results.push(...(t.mockups ?? []));
  }
  const bucket = mediaBucket();
  const variants = await db.select().from(schema.variants).where(eq(schema.variants.productId, d.productId));
  const images: string[] = [];
  const byColour = new Map<string, string>();
  for (const [i, m] of results.entries()) {
    let url = m.mockup_url;
    if (bucket) {
      const res = await fetch(m.mockup_url);
      if (res.ok) {
        const key = `designs/${d.day}/${d.phraseId}-mockup-${i + 1}.jpg`;
        await bucket.put(key, await res.arrayBuffer(), { httpMetadata: { contentType: "image/jpeg" } });
        url = `/uploads/${key}`;
      }
    }
    images.push(url);
    for (const vid of m.variant_ids) {
      const colour = variants.find((v) => v.printfulVariantId === vid)?.options[0];
      if (colour) byColour.set(colour, url);
    }
  }
  await db.batch([
    db.update(schema.products).set({ images, updatedAt: new Date() }).where(eq(schema.products.id, d.productId)),
    ...[...byColour].map(([colour, url]) =>
      db
        .update(schema.variants)
        .set({ imageUrl: url })
        .where(and(eq(schema.variants.productId, d.productId!), inArray(schema.variants.id, variants.filter((v) => v.options[0] === colour).map((v) => v.id)))),
    ),
    db.update(schema.designDrafts).set({ status: "ready" }).where(eq(schema.designDrafts.id, d.id)),
  ]);
  return true;
}

// ---- The email --------------------------------------------------------------

export async function previewImage(d: Draft) {
  if (d.productId) {
    const [p] = await db.select({ images: schema.products.images }).from(schema.products).where(eq(schema.products.id, d.productId));
    if (p?.images[0]) return p.images[0].startsWith("/") ? appUrl(p.images[0]) : p.images[0];
  }
  return d.files.dark ?? d.files.light ?? null;
}

async function sendPreviewEmail(drafts: Draft[]) {
  const to = recipients();
  const ok = drafts.filter((d) => d.status !== "failed");
  const failed = drafts.filter((d) => d.status === "failed");
  const lines: string[] = [`${ok.length} new design${ok.length === 1 ? "" : "s"} are waiting as hidden drafts. Nothing is live until you approve it.`];
  for (const d of ok) {
    const p = findPhrase(d.phraseId);
    const cat = findCategory(d.category);
    if (!p || !cat) continue;
    const img = await previewImage(d);
    lines.push(
      [
        `${cat.label}: ${productTitle(p, d.garment)}`,
        ...(img ? [`Image: ${img}`] : []),
        `Meaning: ${p.m}`,
        `Approve: ${await reviewUrl([d.id], "approve")}`,
        `Skip: ${await reviewUrl([d.id], "skip")}`,
      ].join("\n"),
    );
  }
  if (ok.length > 1) lines.push(`Approve all ${ok.length}: ${await reviewUrl(ok.map((d) => d.id), "approve")}`);
  if (failed.length) lines.push(`Couldn't make: ${failed.map((d) => `${findCategory(d.category)?.label ?? d.category} (${d.error ?? "unknown error"})`).join("; ")}`);
  lines.push(`All drafts are also in your dashboard: ${appUrl("/admin/designs")}`);
  const sent = to.length ? await sendEmail({ to, subject: `Today's new designs (${ok.length})`, text: lines.join("\n\n") }) : false;
  if (sent || !to.length)
    await db
      .update(schema.designDrafts)
      .set({ status: "emailed" })
      .where(inArray(schema.designDrafts.id, ok.filter((d) => d.status === "ready" || d.status === "draft").map((d) => d.id)));
  return sent;
}

// ---- The daily run ----------------------------------------------------------

/** Make today's drafts now (one per category). Categories already done today are skipped. */
export async function makeTodaysDrafts(now = new Date()) {
  const day = dayOf(now);
  const garment = garmentFor(day);
  const existing = await db.select().from(schema.designDrafts).where(eq(schema.designDrafts.day, day));
  const used = new Set((await db.select({ id: schema.designDrafts.phraseId }).from(schema.designDrafts)).map((r) => r.id));
  const [{ n }] = await db.select({ n: count() }).from(schema.designDrafts);
  let serial = n;
  const blank = await loadBlank(garment);
  const out = { made: 0, failed: [] as string[] };
  for (const cat of CATEGORIES) {
    if (existing.some((d) => d.category === cat.id)) continue;
    try {
      await createDraft(cat, day, garment, blank, used, ++serial);
      out.made++;
    } catch (e) {
      out.failed.push(`${cat.label}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return out;
}

/** Hourly: make the day's drafts once it's time, collect mockups, then send the email once. */
export async function runDesignBot(now = new Date()) {
  if (!designBotEnabled()) return { skipped: "off" };
  const day = dayOf(now);
  const summary: Record<string, unknown> = {};
  const today = await db.select().from(schema.designDrafts).where(eq(schema.designDrafts.day, day));
  if (now.getUTCHours() >= RUN_HOUR_UTC() && today.length < CATEGORIES.length && !today.some((d) => d.status === "emailed" || d.status === "approved" || d.status === "skipped")) {
    summary.make = await makeTodaysDrafts(now);
  }
  // Mockups for any recent draft still waiting.
  const since = dayOf(new Date(now.getTime() - 3 * 86_400_000));
  const waiting = await db.select().from(schema.designDrafts).where(and(eq(schema.designDrafts.status, "draft"), gte(schema.designDrafts.day, since)));
  let collected = 0;
  for (const d of waiting) {
    try {
      if (await collectMockups(d)) collected++;
    } catch (e) {
      console.error("mockups", d.id, e);
      await db.update(schema.designDrafts).set({ status: "ready", error: e instanceof Error ? e.message : String(e) }).where(eq(schema.designDrafts.id, d.id));
    }
  }
  summary.mockups = collected;
  // Email once everything from today is ready (or after a few hours regardless).
  const fresh = await db.select().from(schema.designDrafts).where(eq(schema.designDrafts.day, day));
  const pendingEmail = fresh.filter((d) => d.status === "ready" || d.status === "draft");
  const stillWaiting = fresh.some((d) => d.status === "draft");
  const oldest = Math.min(...fresh.map((d) => d.createdAt.getTime()));
  if (pendingEmail.length && (!stillWaiting || now.getTime() - oldest > EMAIL_AFTER_MS)) summary.emailed = await sendPreviewEmail(fresh.filter((d) => d.status !== "emailed" && d.status !== "approved" && d.status !== "skipped"));
  return summary;
}

// ---- Approve / skip -----------------------------------------------------------

export async function draftsByIds(ids: string[]) {
  if (!ids.length) return [];
  return db.select().from(schema.designDrafts).where(inArray(schema.designDrafts.id, ids.slice(0, 20)));
}

export async function recentDrafts(days = 21) {
  const since = dayOf(new Date(Date.now() - days * 86_400_000));
  return db.select().from(schema.designDrafts).where(gte(schema.designDrafts.day, since)).orderBy(desc(schema.designDrafts.createdAt));
}

/** Approve puts the product live; skip deletes it from Printful and the shop. Decided drafts are left alone. */
export async function decideDraft(d: Draft, action: ReviewAction) {
  if (d.status === "approved" || d.status === "skipped") return d.status;
  if (action === "approve") {
    if (!d.productId) throw new Error("This draft has no product to put live.");
    await db.batch([
      db.update(schema.products).set({ visible: true, updatedAt: new Date() }).where(eq(schema.products.id, d.productId)),
      db.update(schema.designDrafts).set({ status: "approved", decidedAt: new Date() }).where(eq(schema.designDrafts.id, d.id)),
    ]);
    return "approved";
  }
  if (d.printfulProductId) {
    await printful(`/store/products/${d.printfulProductId}`, { method: "DELETE" }).catch((e) => {
      if (!(e instanceof Error && /not found/i.test(e.message))) throw e;
    });
  }
  if (d.productId) await db.delete(schema.products).where(eq(schema.products.id, d.productId));
  await db.update(schema.designDrafts).set({ status: "skipped", decidedAt: new Date(), productId: null }).where(eq(schema.designDrafts.id, d.id));
  return "skipped";
}
