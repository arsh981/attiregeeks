import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { and, count, desc, eq, gte, inArray, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { CATEGORIES, category as findCategory, type Category } from "@/lib/design/categories";
import { designSvg, pickLayout, type Ink, type Phrase } from "@/lib/design/layouts";
import { findPhrase, PHRASES } from "@/lib/design/phrases";
import { slugify } from "@/lib/money";
import { appUrl, ownerEmails } from "./config";
import { sendEmail } from "./email";
import { mediaBucket } from "./media";
import { isDarkGarment, isRateLimited, labelFileId, printful, printfulCalls, PrintfulError, printfulEnabled, getSizeGuideHtml, getStoreProduct, type PrintfulStoreVariant } from "./printful";
import { pickProductType, variantOptions } from "./printful-sync";
import { deleteProducts, neededByOrder } from "./delete-products";

/**
 * The daily design bot. Every day after 17:00 UTC (9 AM Vancouver in winter) it
 * makes the day's typography designs (50 by default, evenly across the categories)
 * from the curated phrase library, creates each as a Printful product and a HIDDEN
 * shop product, fetches Printful mockups, then emails the owner once with Approve links.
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
/** New mockup tasks started per 20-minute run (each design needs one, sometimes two). */
const MOCKUP_STARTS = () => Math.max(1, Number(process.env.DESIGN_BOT_MOCKUPS_PER_RUN) || 8);

export function designBotEnabled() {
  return process.env.DESIGN_BOT !== "0" && printfulEnabled();
}

function recipients() {
  const list = (process.env.DESIGN_BOT_EMAILS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return list.length ? list : ownerEmails();
}

const dayOf = (d: Date) => d.toISOString().slice(0, 10);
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
  sizeGuide: string;
  placement: string;
  /** The neck label placement that goes with a DTG front ("label_inside"), or null when the blank has none. */
  labelType: string | null;
  printfile: { width: number; height: number; dpi: number };
  /** Printful's mockup styles and views for this blank (from the printfiles call). */
  optionGroups: string[];
  mockupOptions: string[];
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
  // Printful refuses the DTF label ("label_inside_dtf") next to a DTG front, so use the DTG inside label.
  const labelType = types.includes("label_inside") ? "label_inside" : null;
  const pf = await printful<{ printfiles: { printfile_id: number; width: number; height: number; dpi: number }[]; variant_printfiles: { variant_id: number; placements: Record<string, number> }[]; option_groups?: string[]; options?: string[] }>(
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
  return { garment, productId, typeName: catalog.product.type_name ?? GARMENT_LABEL[garment], description: catalog.product.description ?? "", sizeGuide: await getSizeGuideHtml(productId), placement, labelType, printfile, optionGroups: pf.option_groups ?? [], mockupOptions: pf.options ?? [], variants };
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
  const extra = (size: string) => (/^(4|5|6)XL$/i.test(size) ? 700 : /^3XL$/i.test(size) ? 500 : /^(2XL|XXL)$/i.test(size) ? 300 : 0);
  // A price set on the Designs page wins over the shop's existing prices.
  const set = (await botSettings())[blank.garment === "tee" ? "teePrice" : "hoodiePrice"];
  if (set) return new Map(blank.variants.map((v) => [v.id, set + extra(v.size)]));
  const base = blank.garment === "tee" ? 3499 : 6999;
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

/**
 * Where the art sits in the print area. The areas start close to the collar, so the art
 * starts a little lower (chest height) and fills more of the width; the hoodie's art
 * stays clear of the front pocket.
 */
export const PLACEMENT: Record<Garment, { maxWidth: number; top: number; bottom: number; valign?: number }> = {
  tee: { maxWidth: 0.8, top: 0.09, bottom: 0.62 },
  // Hoodies: as wide as the print area allows, and short designs sit lower on the chest instead of under the hood.
  hoodie: { maxWidth: 0.98, top: 0.08, bottom: 0.8, valign: 0.45 },
};

/** A variant's files: the design on the front, plus the logo neck label when the blank takes one. */
export function designFiles(blank: Pick<Blank, "placement" | "labelType">, v: { dark: boolean }, files: { dark?: string; light?: string }, withLabel = true) {
  const out: { type: string; url?: string; id?: number }[] = [{ type: blank.placement, url: v.dark ? files.dark : files.light }];
  const labelId = withLabel && blank.labelType ? labelFileId(v.dark) : null;
  if (labelId) out.push({ type: blank.labelType!, id: labelId });
  return out;
}

async function createDraft(cat: Category, phrase: Phrase, day: string, garment: Garment, blank: Blank, serial: number) {
  const layout = pickLayout(phrase, serial + CATEGORIES.indexOf(cat), cat.id);
  const [draft] = await db.insert(schema.designDrafts).values({ day, category: cat.id, phraseId: phrase.id, layout, garment, serial }).returning();

  let syncId: number | null = null;
  try {
    // Print files: light ink for dark garments, dark ink for light ones. 150 dpi keeps the PNG inside Worker memory.
    const { printfile } = blank;
    const width = Math.min(2400, Math.round((printfile.width * 150) / (printfile.dpi || 150)));
    const files: { dark?: string; light?: string } = {};
    for (const shade of ["dark", "light"] as const) {
      if (!blank.variants.some((v) => v.dark === (shade === "dark"))) continue;
      const ink: Ink = shade === "dark" ? cat.onDark : cat.onLight;
      const { svg } = designSvg({ phrase, layout, ink, category: cat.label, serial, canvas: printfile, ...PLACEMENT[garment] });
      files[shade] = await renderToR2(svg, width, `designs/${day}/${phrase.id}-${shade}.png`);
    }

    const title = productTitle(phrase, garment);
    const prices = await pricesFor(blank);
    const body = (withLabel: boolean) => ({
      sync_product: { external_id: `design-${draft.id}`, name: title },
      sync_variants: blank.variants.map((v) => ({
        external_id: `design-${draft.id}-${v.id}`,
        variant_id: v.id,
        retail_price: (prices.get(v.id)! / 100).toFixed(2),
        files: designFiles(blank, v, files, withLabel),
      })),
    });
    const created = await printful<{ id: number }>("/store/products", { method: "POST", body: body(true) }).catch((e) => {
      // If Printful won't take the neck label on a store product, make it without one rather than not at all.
      if (e instanceof Error && /label/i.test(e.message)) return printful<{ id: number }>("/store/products", { method: "POST", body: body(false) });
      throw e;
    });
    syncId = created.id;
    const { sync_variants } = await getStoreProduct(created.id);
    const productId = await addHiddenProduct({ phrase, cat, garment, blank, title, syncId: created.id, syncVariants: sync_variants });
    // Mockups are started by the 20-minute runs, a few at a time, because Printful's mockup generator is rate limited.
    await db
      .update(schema.designDrafts)
      .set({ files, productId, printfulProductId: String(created.id), mockupTask: null })
      .where(eq(schema.designDrafts.id, draft.id));
  } catch (e) {
    // Don't leave a half-made product in Printful.
    if (syncId) await printful(`/store/products/${syncId}`, { method: "DELETE" }).catch(() => {});
    const error = (e instanceof Error ? e.message : String(e)).slice(0, 500);
    console.error("design draft failed", phrase.id, error);
    // Printful asking us to slow down isn't a broken design: drop the row so the phrase is made on a later run.
    if (isRateLimited(e)) await db.delete(schema.designDrafts).where(eq(schema.designDrafts.id, draft.id));
    else await db.update(schema.designDrafts).set({ status: "failed", error }).where(eq(schema.designDrafts.id, draft.id));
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
      descriptionHtml: descriptionHtml(phrase, cat, blank.description) + blank.sizeGuide,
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

/** The files a mockup shows: the front design, plus our logo on the inside neck label so the label photo shows it. */
function mockupFiles(blank: Blank, url: string, dark: boolean, withLabel: boolean) {
  const { width, height } = blank.printfile;
  const files: Record<string, unknown>[] = [{ placement: blank.placement, image_url: url, position: { area_width: width, area_height: height, width, height, top: 0, left: 0 } }];
  if (withLabel && blank.labelType) files.push({ placement: blank.labelType, image_url: appUrl(`/media/design/logo-${dark ? "white" : "black"}.png`) });
  return files;
}

/** Creates a Printful mockup task; if Printful refuses the label picture, tries again without it. */
async function createMockupTask(blank: Blank, body: Record<string, unknown>, url: string, dark: boolean, withLabel = true) {
  const send = (label: boolean) =>
    printful<{ task_key: string }>(`/mockup-generator/create-task/${blank.productId}`, { method: "POST", body: { format: "jpg", width: 2000, ...body, files: mockupFiles(blank, url, dark, label) } });
  try {
    return await send(withLabel);
  } catch (e) {
    if (!(e instanceof PrintfulError) || e.status === 429 || !blank.labelType || !withLabel) throw e;
    return send(false);
  }
}

/**
 * If Printful fails a photo task, the next try asks for less: first without our label picture, then just
 * Printful's plain photo. The step is kept in the draft's error text, which also keeps it in the queue.
 */
const PHOTO_STEPS = ["Redoing photos in the new style", "Retrying photos without the label picture", "Retrying photos in Printful's basic style"];
const photoStep = (d: Pick<Draft, "error">) => Math.max(0, PHOTO_STEPS.indexOf(d.error ?? ""));
const inPhotoQueue = (d: Pick<Draft, "error">) => PHOTO_STEPS.includes(d.error ?? "");

// With no style picked: a model / flat photo of the front, plus the back and the inside label.
const PREFERRED_GROUPS = [/^men'?s$/i, /lifestyle/i, /flat/i, /ghost/i];
const DEFAULT_VIEW = /^(front|back)$|label/i;

function defaultParams(blank: Pick<Blank, "optionGroups" | "mockupOptions">) {
  const groups = PREFERRED_GROUPS.flatMap((re) => blank.optionGroups.filter((g) => re.test(g))).slice(0, 2);
  const options = blank.mockupOptions.filter((o) => DEFAULT_VIEW.test(o));
  return { ...(groups.length ? { option_groups: groups } : {}), ...(options.length ? { options } : {}) };
}

/** Option groups and options to ask Printful for, from the chosen views. */
function viewParams(views: MockupStyle[] | undefined) {
  if (!views?.length) return {};
  const groups = [...new Set(views.map((v) => v.group))];
  const options = [...new Set(views.map((v) => v.option).filter((o): o is string => !!o))];
  return { option_groups: groups, ...(options.length ? { options } : {}) };
}

/** One Printful mockup task per ink (one variant per colour). Returns "task1,task2". */
async function startMockups(blank: Blank, files: { dark?: string; light?: string }, step = 0) {
  const keys: string[] = [];
  const views = (await botSettings()).mockupViews?.[blank.garment];
  const params = step >= 2 ? {} : views?.length ? viewParams(views) : defaultParams(blank);
  for (const shade of ["dark", "light"] as const) {
    const url = files[shade];
    if (!url) continue;
    const perColour = new Map<string, number>();
    for (const v of blank.variants) if (v.dark === (shade === "dark") && !perColour.has(v.color)) perColour.set(v.color, v.id);
    const task = await createMockupTask(blank, { variant_ids: [...perColour.values()], ...params }, url, shade === "dark", step < 1);
    keys.push(task.task_key);
  }
  return keys.join(",") || null;
}

/** Checks a draft's mockup tasks; when done, copies the pictures to R2 and puts them on the product. */
async function collectMockups(d: Draft, blanks: BlankCache, budget: { starts: number }) {
  if (!d.productId) return false;
  if (!d.mockupTask) {
    // Not started yet (or Printful asked us to slow down): start it if this run still has room.
    if (budget.starts <= 0) return false;
    budget.starts--;
    const mockupTask = await startMockups(await blanks(d.garment), d.files, photoStep(d));
    await db.update(schema.designDrafts).set({ mockupTask, error: inPhotoQueue(d) ? d.error : null }).where(eq(schema.designDrafts.id, d.id));
    return false;
  }
  const results: MockupResult[] = [];
  const firstOfTask: MockupResult[] = []; // one per ink (dark / light), for the extra views
  for (const key of d.mockupTask.split(",")) {
    const t = await printful<{ status: string; error?: string; mockups?: MockupResult[] }>(`/mockup-generator/task?task_key=${encodeURIComponent(key)}`);
    if (t.status === "pending") return false;
    if (t.status !== "completed") throw new Error(`Mockups failed: ${t.error ?? t.status}`);
    if (t.mockups?.[0]) firstOfTask.push(t.mockups[0]);
    results.push(...(t.mockups ?? []));
  }
  const bucket = mediaBucket();
  const variants = await db.select().from(schema.variants).where(eq(schema.variants.productId, d.productId));
  const images: string[] = [];
  const byColour = new Map<string, string>();
  const views = (await botSettings()).mockupViews?.[d.garment] ?? [];
  const stamp = Date.now().toString(36);
  let n = 0;
  // The file name says the colour and side ("…-black-back.jpg") so the product page can label the photo.
  const colourOf = (m: MockupResult) => variants.find((v) => v.printfulVariantId != null && m.variant_ids.includes(v.printfulVariantId))?.options[0];
  const keep = async (src: string, tag = "") => {
    if (!bucket) return src;
    const res = await fetch(src);
    if (!res.ok) return src;
    const key = `designs/${d.day}/${d.phraseId}-mockup-${stamp}-${++n}${tag ? `-${tag}` : ""}.jpg`;
    await bucket.put(key, await res.arrayBuffer(), { httpMetadata: { contentType: "image/jpeg" } });
    return `/uploads/${key}`;
  };
  const pick = (m: MockupResult, v: MockupStyle) => m.extra?.find((x) => x.option_group === v.group && (!v.option || x.option === v.option))?.url;
  // No style picked: the front in the most modern group Printful gave us, then the back and the label.
  const rank = (g = "") => {
    const i = PREFERRED_GROUPS.findIndex((re) => re.test(g));
    return i < 0 ? 99 : i;
  };
  const auto = (m: MockupResult, re: RegExp) => [...(m.extra ?? [])].filter((x) => re.test(x.option ?? x.title ?? "")).sort((a, b) => rank(a.option_group) - rank(b.option_group))[0]?.url;
  // One main photo per colour first, then the extra views (back, label…) of each ink once.
  const extras: string[] = [];
  for (const m of results) {
    const url = await keep((views[0] ? pick(m, views[0]) : auto(m, /^front$/i)) ?? m.mockup_url, [slugify(colourOf(m) ?? ""), "front"].filter(Boolean).join("-"));
    images.push(url);
    for (const vid of m.variant_ids) {
      const colour = variants.find((v) => v.printfulVariantId === vid)?.options[0];
      if (colour) byColour.set(colour, url);
    }
  }
  for (const m of firstOfTask) {
    const srcs = views.length ? views.slice(1).map((v) => [pick(m, v), /back/i.test(v.option ?? "") ? "back" : /label/i.test(v.option ?? "") ? "label" : ""]) : [[auto(m, /^back$/i), "back"], [auto(m, /label/i), "label"]];
    const colour = slugify(colourOf(m) ?? "");
    for (const [src, view] of srcs) if (src) extras.push(await keep(src, [colour, view].filter(Boolean).join("-")));
  }
  images.push(...extras);
  // Keep the sharp artwork close-ups (they don't come from Printful).
  const [current] = await db.select({ images: schema.products.images }).from(schema.products).where(eq(schema.products.id, d.productId));
  images.push(...(current?.images ?? []).filter((u) => u.includes("-detail")));
  await db.batch([
    db.update(schema.products).set({ images, updatedAt: new Date() }).where(eq(schema.products.id, d.productId)),
    ...[...byColour].map(([colour, url]) =>
      db
        .update(schema.variants)
        .set({ imageUrl: url })
        .where(and(eq(schema.variants.productId, d.productId!), inArray(schema.variants.id, variants.filter((v) => v.options[0] === colour).map((v) => v.id)))),
    ),
    ...(d.status === "draft" ? [db.update(schema.designDrafts).set({ status: "ready" }).where(eq(schema.designDrafts.id, d.id))] : []),
    ...(inPhotoQueue(d) ? [db.update(schema.designDrafts).set({ error: null }).where(eq(schema.designDrafts.id, d.id))] : []),
  ]);
  return true;
}

// ---- Artwork close-ups --------------------------------------------------------

/**
 * A square close-up of the artwork on the garment colour, drawn straight from the vector design, so the
 * small lines (the meaning, the serial) are readable even when Printful's photo is soft.
 */
export function closeupSvg(d: Pick<Draft, "phraseId" | "layout" | "category" | "serial">, shade: "dark" | "light") {
  const phrase = findPhrase(d.phraseId);
  const cat = findCategory(d.category);
  if (!phrase || !cat) return null;
  const ink: Ink = shade === "dark" ? cat.onDark : cat.onLight;
  const art = designSvg({ phrase, layout: d.layout as Parameters<typeof designSvg>[0]["layout"], ink, category: cat.label, serial: d.serial });
  const size = Math.round(Math.max(art.width, art.height) * 1.12);
  const inner = art.svg.replace("<svg ", `<svg x="${Math.round((size - art.width) / 2)}" y="${Math.round((size - art.height) / 2)}" `);
  const bg = shade === "dark" ? "#141414" : "#F4F1EA";
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><rect width="${size}" height="${size}" fill="${bg}"/>${inner}</svg>`;
}

/** Adds artwork close-ups to designs whose product doesn't have them yet (a few per run). */
async function addCloseups(limit: number) {
  const rows = await db
    .select({ d: schema.designDrafts, images: schema.products.images })
    .from(schema.designDrafts)
    .innerJoin(schema.products, eq(schema.products.id, schema.designDrafts.productId))
    .where(inArray(schema.designDrafts.status, ["ready", "emailed", "approved"]))
    .orderBy(desc(schema.designDrafts.createdAt));
  // Live designs first.
  const todo = rows.filter(({ images }) => !images.some((u) => u.includes("-detail"))).sort((a, b) => Number(b.d.status === "approved") - Number(a.d.status === "approved"));
  let added = 0;
  for (const { d, images } of todo.slice(0, limit)) {
    const urls: string[] = [];
    for (const shade of ["dark", "light"] as const) {
      if (!d.files[shade]) continue;
      const svg = closeupSvg(d, shade);
      if (!svg) continue;
      const url = await renderToR2(svg, 1600, `designs/${d.day}/${d.phraseId}-${shade}-detail.png`);
      urls.push(url.replace(appUrl(""), ""));
    }
    if (!urls.length) continue;
    await db.update(schema.products).set({ images: [...images, ...urls], updatedAt: new Date() }).where(eq(schema.products.id, d.productId!));
    added++;
  }
  return added;
}

// ---- Mockup styles ----------------------------------------------------------

type MockupResult = { variant_ids: number[]; mockup_url: string; extra?: { title?: string; url: string; option?: string; option_group?: string }[] };

/** Starts one Printful task per garment that photographs a recent design in every mockup style Printful has. */
export async function startStyleSamples() {
  const settings = await botSettings();
  const samples = { ...settings.styleSamples };
  const blanks = blankCache();
  for (const garment of ["tee", "hoodie"] as const) {
    const [d] = await db
      .select()
      .from(schema.designDrafts)
      .where(and(eq(schema.designDrafts.garment, garment), inArray(schema.designDrafts.status, ["draft", "ready", "emailed", "approved"])))
      .orderBy(desc(schema.designDrafts.createdAt))
      .limit(1);
    const url = d?.files.dark ?? d?.files.light;
    if (!url) {
      samples[garment] = { at: new Date().toISOString(), error: `No ${GARMENT_LABEL[garment].toLowerCase()} design to photograph yet.` };
      continue;
    }
    const blank = await blanks(garment);
    const pf = await printful<{ option_groups?: string[] }>(`/mockup-generator/printfiles/${blank.productId}`);
    const variant = blank.variants.find((v) => v.dark === !!d.files.dark) ?? blank.variants[0];
    const task = await createMockupTask(blank, { variant_ids: [variant.id], option_groups: pf.option_groups ?? [] }, url, variant.dark);
    samples[garment] = { task: task.task_key, at: new Date().toISOString() };
  }
  await saveBotSettings({ styleSamples: samples });
  return samples;
}

/** Collects finished style samples into R2. Returns true while some are still being made. */
export async function collectStyleSamples() {
  const settings = await botSettings();
  const samples = { ...settings.styleSamples };
  let pending = false;
  let changed = false;
  for (const garment of ["tee", "hoodie"] as const) {
    const s = samples[garment];
    if (!s?.task || s.images) continue;
    const t = await printful<{ status: string; error?: string; mockups?: MockupResult[] }>(`/mockup-generator/task?task_key=${encodeURIComponent(s.task)}`);
    if (t.status === "pending") {
      pending = true;
      continue;
    }
    changed = true;
    if (t.status !== "completed") {
      samples[garment] = { ...s, error: t.error ?? t.status };
      continue;
    }
    const found: StyleSample[] = [];
    const seen = new Set<string>();
    for (const m of t.mockups ?? []) {
      // The main picture repeats one of the styles below, so only the labelled extras are kept.
      seen.add(m.mockup_url);
      for (const x of m.extra ?? []) {
        if (seen.has(x.url) || !x.option_group) continue;
        seen.add(x.url);
        found.push({ group: x.option_group, option: x.option ?? x.title ?? "", url: x.url });
      }
    }
    const bucket = mediaBucket();
    const stamp = Date.now();
    const images: StyleSample[] = [];
    for (const [i, img] of found.entries()) {
      let url = img.url;
      if (bucket) {
        const res = await fetch(img.url);
        if (res.ok) {
          const key = `designs/styles/${garment}-${stamp}-${i + 1}.jpg`;
          await bucket.put(key, await res.arrayBuffer(), { httpMetadata: { contentType: "image/jpeg" } });
          url = `/uploads/${key}`;
        }
      }
      images.push({ ...img, url });
    }
    samples[garment] = { at: s.at, images };
  }
  if (changed) await saveBotSettings({ styleSamples: samples });
  return pending;
}

/**
 * Sets the photo views for one garment: "main" makes a view the main photo (one per colour), "add"/"remove"
 * toggle it as an extra gallery photo (back, label…), "reset" goes back to Printful's default photo.
 */
export async function setMockupView(garment: Garment, op: "main" | "add" | "remove" | "reset", view?: MockupStyle) {
  const all = { ...(await botSettings()).mockupViews };
  const same = (a: MockupStyle) => !!view && a.group === view.group && (a.option ?? "") === (view.option ?? "");
  let list = all[garment] ?? [];
  if (op === "reset") list = [];
  else if (op === "main" && view) list = [view, ...list.slice(1).filter((v) => !same(v))];
  else if (op === "add" && view) {
    if (!list.length) throw new Error("Pick a main photo first, then add extra views.");
    if (!list.some(same)) list = [...list, view];
  } else if (op === "remove") list = [list[0], ...list.slice(1).filter((v) => !same(v))].filter(Boolean);
  if (list.length) all[garment] = list;
  else delete all[garment];
  await saveBotSettings({ mockupViews: all });
}

const REDO_PHOTOS = PHOTO_STEPS[0];

/** Queues waiting and live designs to be re-photographed in the chosen style. */
export async function redoPhotos(garment?: Garment) {
  const rows = (await db.select().from(schema.designDrafts).where(inArray(schema.designDrafts.status, ["ready", "emailed", "approved"]))).filter(
    (d) => d.productId && (!garment || d.garment === garment),
  );
  // The old photos stay up until the new ones replace them; the marker puts the design back in the cron's queue.
  for (let i = 0; i < rows.length; i += 50) {
    const ids = rows.slice(i, i + 50).map((d) => d.id);
    await db.update(schema.designDrafts).set({ mockupTask: null, error: REDO_PHOTOS }).where(inArray(schema.designDrafts.id, ids));
  }
  return rows.length;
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
  return to.length ? sendEmail({ to, subject: `Today's new designs (${ok.length})`, text: lines.join("\n\n") }) : false;
}

// ---- Runs -------------------------------------------------------------------

type BlankCache = (g: Garment) => Promise<Blank>;
function blankCache(): BlankCache {
  const cache = new Map<Garment, Promise<Blank>>();
  return (g) => {
    if (!cache.has(g)) cache.set(g, loadBlank(g));
    return cache.get(g)!;
  };
}

async function usedPhraseIds() {
  return new Set((await db.select({ id: schema.designDrafts.phraseId }).from(schema.designDrafts)).map((r) => r.id));
}

async function draftCount() {
  const [{ n }] = await db.select({ n: count() }).from(schema.designDrafts);
  return n;
}

// How many drafts a day (Arsh chose 50 on Dec 19: 10 per category). Saved in settings from /admin/designs.
type MockupStyle = { group: string; option?: string };
type StyleSample = { group: string; option: string; url: string };
type BotSettings = {
  perDay?: number;
  libraryDoneEmailedAt?: string;
  failNoticeDay?: string;
  teePrice?: number;
  hoodiePrice?: number;
  /** Printful mockup views per garment: the first is the main photo (one per colour), the rest are added to the gallery (back, label…). None = Printful's default photo. */
  mockupViews?: Partial<Record<Garment, MockupStyle[]>>;
  /** Set once every design was queued for the sharper photos with back and label views (Dec 23; V3 re-queues after the first try stalled). */
  photosV3At?: string;
  /** Arsh paused new designs (Dec 24). Photos and close-ups of existing designs still run. */
  paused?: boolean;
  /** Set once the Dec 24 pause was applied, so a later Resume sticks. */
  pauseAppliedAt?: string;
  /** Arsh asked on Dec 24 to remove all bot products: "hide" takes them off the shop, "delete" removes them everywhere. */
  removeBots?: { mode: "hide" | "delete"; at: string; done?: string; kept?: string[] };
  /** Sample photos of one design in every Printful style, so Arsh can pick one. */
  styleSamples?: Partial<Record<Garment, { task?: string; at: string; images?: StyleSample[]; error?: string }>>;
};
export const PER_DAY_CHOICES = [5, 10, 25, 50];

export async function botSettings(): Promise<BotSettings> {
  const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, "design_bot"));
  return (row?.value as BotSettings | undefined) ?? {};
}

export async function saveBotSettings(patch: BotSettings) {
  const value = { ...(await botSettings()), ...patch };
  await db
    .insert(schema.settings)
    .values({ key: "design_bot", value })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value, updatedAt: new Date() } });
}

export async function perDay() {
  const n = (await botSettings()).perDay;
  return typeof n === "number" && n > 0 && n <= 100 ? n : 50;
}

/** Drafts per run. The cron runs every 20 minutes, so 50 take about an hour, inside Printful's rate limits. */
const BATCH = () => {
  const n = Number(process.env.DESIGN_BOT_BATCH);
  return Number.isInteger(n) && n > 0 && n <= 40 ? n : 15;
};

/** Phrases not used yet, a category at a time in turn so every category fills evenly. */
export function remainingPhrases(used: Set<string>) {
  const lists = CATEGORIES.map((c) => PHRASES[c.id].map((p, i) => ({ cat: c, phrase: p, index: i })).filter((x) => !used.has(x.phrase.id)));
  const out: { cat: Category; phrase: Phrase; index: number }[] = [];
  for (let i = 0; lists.some((l) => i < l.length); i++) for (const l of lists) if (l[i]) out.push(l[i]);
  return out;
}

/** The next drafts from the library. Tees and hoodies alternate by the phrase's place in its list. */
export async function makeNextBatch(now = new Date(), limit = BATCH()) {
  const used = await usedPhraseIds();
  const all = remainingPhrases(used);
  const todo = all.slice(0, limit);
  let serial = await draftCount();
  const blanks = blankCache();
  const out = { made: 0, left: all.length - todo.length, failed: [] as string[] };
  for (const { cat, phrase, index } of todo) {
    // The same problem every time (say Printful refusing the product): stop instead of using up the library.
    if (out.failed.length >= 3 && !out.made) break;
    const garment: Garment = index % 2 === 0 ? "tee" : "hoodie";
    try {
      await createDraft(cat, phrase, dayOf(now), garment, await blanks(garment), ++serial);
      out.made++;
    } catch (e) {
      out.failed.push(`${phrase.id}: ${e instanceof Error ? e.message : String(e)}`);
      if (isRateLimited(e)) break; // Printful asked us to slow down
    }
  }
  return out;
}

/** The day's email when there are many: counts per category, a few mockups, Approve all and a link to the Designs page. */
async function sendDigestEmail(drafts: Draft[]) {
  const ok = drafts.filter((d) => d.status !== "failed");
  const failed = drafts.length - ok.length;
  const lines = [`${ok.length} new designs are waiting as hidden drafts. Nothing is live until you approve it.`];
  lines.push(CATEGORIES.map((c) => `${c.label}: ${ok.filter((d) => d.category === c.id).length}`).join("\n"));
  for (const c of CATEGORIES) {
    const d = ok.find((x) => x.category === c.id);
    const p = d && findPhrase(d.phraseId);
    const img = d && (await previewImage(d));
    if (d && p) lines.push([`${c.label}, for example: ${productTitle(p, d.garment)}`, ...(img ? [`Image: ${img}`] : [])].join("\n"));
  }
  lines.push(`Review designs: ${appUrl("/admin/designs")}`);
  if (ok.length) lines.push(`Approve all ${ok.length}: ${await reviewUrl(ok.map((d) => d.id), "approve")}`);
  if (failed) lines.push(`${failed} couldn't be made. They're listed on the Designs page.`);
  const to = recipients();
  return to.length ? sendEmail({ to, subject: `Today's new designs (${ok.length})`, text: lines.join("\n\n") }) : false;
}

/** Every 20 minutes: after the hour, make the day's drafts in batches, collect mockups, then email once. */
export async function runDesignBot(now = new Date()) {
  if (!designBotEnabled()) return { skipped: "off" };
  const day = dayOf(now);
  const quota = await perDay();
  const summary: Record<string, unknown> = {};

  // Arsh's Dec 24 request to remove all bot products (applied once; the bot stays paused).
  const REMOVE_BOTS_MODE = "delete" as "hide" | "delete" | null; // Arsh chose "Delete everywhere, for good"
  if (REMOVE_BOTS_MODE && !(await botSettings()).removeBots) await saveBotSettings({ removeBots: { mode: REMOVE_BOTS_MODE, at: now.toISOString() }, paused: true, pauseAppliedAt: now.toISOString() });
  const removal = (await botSettings()).removeBots;
  if (removal && !removal.done) {
    const { left, kept } = await removeBotProducts(removal.mode);
    if (!left) await saveBotSettings({ removeBots: { ...removal, done: now.toISOString(), kept } });
    summary.removed = { mode: removal.mode, left, kept: kept.length };
    return summary;
  }

  // Designs that failed only because Printful asked us to slow down are made again (their Printful product was already removed).
  const rateFailed = (await db.select().from(schema.designDrafts).where(eq(schema.designDrafts.status, "failed"))).filter((d) => isRateLimited(new Error(d.error ?? "")));
  if (rateFailed.length) await db.delete(schema.designDrafts).where(inArray(schema.designDrafts.id, rateFailed.slice(0, 90).map((d) => d.id)));

  const today = await db.select().from(schema.designDrafts).where(eq(schema.designDrafts.day, day));
  const emailedToday = today.some((d) => d.status === "emailed");
  // Arsh asked on Dec 24 to pause the bot until he says resume: applied once, then the admin button decides.
  if (!(await botSettings()).pauseAppliedAt) await saveBotSettings({ paused: true, pauseAppliedAt: now.toISOString() });
  const paused = !!(await botSettings()).paused;
  if (paused) summary.paused = true;
  if (!paused && now.getUTCHours() >= RUN_HOUR_UTC() && today.length < quota && !emailedToday) {
    summary.make = await makeNextBatch(now, Math.min(BATCH(), quota - today.length));
  }

  // Mockups for every recent design that still has no pictures, whatever its status: emailed or
  // approved before the mockups came back still needs them. Oldest first, a few new tasks per run.
  // One-off: re-photograph every design at 2000px with the back and label views (old photos stay meanwhile).
  if (!(await botSettings()).photosV3At) {
    const n = await redoPhotos();
    await saveBotSettings({ photosV3At: now.toISOString() });
    if (n) summary.redoPhotos = n;
  }
  const since = dayOf(new Date(now.getTime() - 7 * 86_400_000));
  const waiting = (
    await db
      .select({ d: schema.designDrafts, images: schema.products.images })
      .from(schema.designDrafts)
      .leftJoin(schema.products, eq(schema.products.id, schema.designDrafts.productId))
      // Older designs only when "Redo photos" queued them.
      .where(and(inArray(schema.designDrafts.status, ["draft", "ready", "emailed", "approved"]), or(gte(schema.designDrafts.day, since), inArray(schema.designDrafts.error, PHOTO_STEPS))))
      .orderBy(schema.designDrafts.createdAt)
  )
    .filter(({ d, images }) => d.productId && (d.status === "draft" || inPhotoQueue(d) || !images?.length || images.every((u) => u.endsWith(".png"))))
    // Live designs being re-photographed first (shoppers see them), then new drafts, oldest first within each.
    .map((w, i) => ({ ...w, rank: (w.d.status === "approved" ? 0 : w.d.status === "draft" ? 1 : 2) * 10_000 + i }))
    .sort((a, b) => a.rank - b.rank)
    .slice(0, 120);
  // Designs that already have real photos (being redone in a new style) keep them if Printful fails.
  const hasPhotos = new Set(waiting.filter(({ images }) => images?.some((u) => !u.endsWith(".png"))).map(({ d }) => d.id));
  try {
    await collectStyleSamples();
  } catch (e) {
    console.error("style samples", e);
  }
  const blanks = blankCache();
  const budget = { starts: MOCKUP_STARTS() };
  // Printful allows about 120 calls a minute for the whole store: leave room for orders and the rest of the run.
  const callLimit = printfulCalls.count + (Number(process.env.DESIGN_BOT_PRINTFUL_CALLS_PER_RUN) || 60);
  let collected = 0;
  for (const { d } of waiting) {
    if (printfulCalls.count >= callLimit) break;
    try {
      if (await collectMockups(d, blanks, budget)) collected++;
    } catch (e) {
      console.error("mockups", d.id, e);
      if (isRateLimited(e)) {
        // Not a real failure: stop for this run. A task Printful turned down for it is started again later.
        if (!(e instanceof PrintfulError)) await db.update(schema.designDrafts).set({ mockupTask: null }).where(eq(schema.designDrafts.id, d.id));
        break;
      }
      const step = photoStep(d);
      if (step < PHOTO_STEPS.length - 1) {
        // Ask for a simpler photo next time.
        await db.update(schema.designDrafts).set({ mockupTask: null, error: PHOTO_STEPS[step + 1] }).where(eq(schema.designDrafts.id, d.id));
        continue;
      }
      // Give up on mockups after a few days of real errors and fall back to the flat artwork.
      if (!hasPhotos.has(d.id) && now.getTime() - d.createdAt.getTime() > 3 * 86_400_000) await fallBackToArtwork(d, e);
      else {
        const error = e instanceof Error ? e.message : String(e);
        await db.update(schema.designDrafts).set({ mockupTask: null, error }).where(eq(schema.designDrafts.id, d.id));
      }
    }
  }
  summary.mockups = collected;
  try {
    const closeups = await addCloseups(Number(process.env.DESIGN_BOT_CLOSEUPS_PER_RUN) || 12);
    if (closeups) summary.closeups = closeups;
  } catch (e) {
    console.error("closeups", e);
  }

  // Printful's cost for designs that don't have one yet (a few per run).
  const noCost = (
    await db
      .select()
      .from(schema.designDrafts)
      .where(and(inArray(schema.designDrafts.status, ["draft", "ready", "emailed", "approved"]), gte(schema.designDrafts.day, since)))
  )
    .filter((d) => d.productId && !d.cost)
    .slice(0, COSTS_PER_RUN);
  let costed = 0;
  for (const d of noCost) {
    try {
      if (await estimateCost(d)) costed++;
    } catch (e) {
      console.error("design cost", d.id, e);
      if (e instanceof PrintfulError && e.status === 429) break;
    }
  }
  summary.costs = costed;

  // Email once the day's batch is complete (quota reached or library empty) and mockups are in, or after a few hours regardless.
  const fresh = await db.select().from(schema.designDrafts).where(eq(schema.designDrafts.day, day));
  const left = remainingPhrases(await usedPhraseIds()).length;
  const unsent = fresh.filter((d) => d.status === "ready" || d.status === "draft" || d.status === "failed");
  const complete = fresh.length >= quota || !left;
  const stillWaiting = fresh.some((d) => d.status === "draft");
  const oldest = Math.min(...fresh.map((d) => d.createdAt.getTime()));
  if (!fresh.some((d) => d.status === "emailed") && unsent.some((d) => d.status !== "failed") && complete && (!stillWaiting || now.getTime() - oldest > EMAIL_AFTER_MS)) {
    summary.emailed = unsent.length > 10 ? await sendDigestEmail(unsent) : await sendPreviewEmail(unsent);
    await db
      .update(schema.designDrafts)
      .set({ status: "emailed" })
      .where(inArray(schema.designDrafts.id, unsent.filter((d) => d.status === "ready" || d.status === "draft").map((d) => d.id)));
  }

  // Nothing could be made today: say so once, with the error, instead of staying silent.
  const failedToday = fresh.filter((d) => d.status === "failed");
  if (fresh.length && failedToday.length === fresh.length && (await botSettings()).failNoticeDay !== day && recipients().length) {
    await sendEmail({
      to: recipients(),
      subject: `Today's designs couldn't be made (${failedToday.length})`,
      text: `The design bot drew ${failedToday.length} designs today but couldn't create them as products, so nothing is waiting for approval.\n\nError: ${failedToday[0].error ?? "unknown"}\n\nOnce it's fixed, press "Retry failed" on the Designs page: ${appUrl("/admin/designs")}`,
    });
    await saveBotSettings({ failNoticeDay: day });
  }

  // Tell the owner once when the library runs out, so new phrases can be added.
  if (!left && !(await botSettings()).libraryDoneEmailedAt && recipients().length) {
    await sendEmail({
      to: recipients(),
      subject: "The design library is used up",
      text: `Every phrase in the design library has been made into a draft, so no new designs will come until more phrases are added.\n\nReview designs: ${appUrl("/admin/designs")}`,
    });
    await saveBotSettings({ libraryDoneEmailedAt: now.toISOString() });
  }
  return summary;
}

const COSTS_PER_RUN = 10;
// Any Canadian address gives the item cost and a typical shipping price; nothing is ordered.
const COST_RECIPIENT = { address1: "1 Main St", city: "Vancouver", state_code: "BC", country_code: "CA", zip: "V6B 1A1" };

/** Asks Printful what one of this design costs (cheapest size), without placing an order. */
export async function estimateCost(d: Draft) {
  if (!d.productId) return false;
  const variants = await db.select().from(schema.variants).where(eq(schema.variants.productId, d.productId));
  const cheapest = variants.filter((v) => v.printfulSyncVariantId).sort((a, b) => a.priceCents - b.priceCents)[0];
  if (!cheapest) return false;
  const r = await printful<{ costs: { currency: string; subtotal: number | string; shipping: number | string } }>("/orders/estimate-costs", {
    method: "POST",
    body: { recipient: COST_RECIPIENT, items: [{ sync_variant_id: Number(cheapest.printfulSyncVariantId), quantity: 1 }] },
  });
  const cost = { currency: r.costs.currency, item: Number(r.costs.subtotal), shipping: Number(r.costs.shipping) };
  if (!Number.isFinite(cost.item)) return false;
  await db.update(schema.designDrafts).set({ cost }).where(eq(schema.designDrafts.id, d.id));
  return true;
}

/** Sets a design's selling price (the cheapest size); bigger sizes keep their extra. Returns the new price. */
export async function setDraftPrice(d: Draft, cents: number) {
  if (!d.productId) throw new Error("This design has no product.");
  const variants = await db.select().from(schema.variants).where(eq(schema.variants.productId, d.productId));
  if (!variants.length) return 0;
  const delta = cents - Math.min(...variants.map((v) => v.priceCents));
  if (!delta) return cents;
  await db.batch([
    db.update(schema.variants).set({ priceCents: sql`${schema.variants.priceCents} + ${delta}` }).where(eq(schema.variants.productId, d.productId)),
    db.update(schema.products).set({ updatedAt: new Date() }).where(eq(schema.products.id, d.productId)),
  ] as never);
  return cents;
}

/** Saves the default tee/hoodie price for new designs and applies it to the ones still waiting. */
export async function setDesignPrices(prices: { teePrice?: number; hoodiePrice?: number }) {
  await saveBotSettings(prices);
  const waiting = await db.select().from(schema.designDrafts).where(inArray(schema.designDrafts.status, WAITING));
  let n = 0;
  for (const d of waiting) {
    const cents = d.garment === "tee" ? prices.teePrice : prices.hoodiePrice;
    if (cents && d.productId) {
      await setDraftPrice(d, cents);
      n++;
    }
  }
  return n;
}

/** No mockups: show the print file itself on the product so it isn't picture-less. */
async function fallBackToArtwork(d: Draft, e: unknown) {
  const images = [d.files.dark, d.files.light].filter((u): u is string => !!u).map((u) => u.replace(appUrl(""), ""));
  if (d.productId) await db.update(schema.products).set({ images }).where(eq(schema.products.id, d.productId));
  await db
    .update(schema.designDrafts)
    .set({ ...(d.status === "draft" ? { status: "ready" as const } : {}), error: `No Printful mockups (${e instanceof Error ? e.message : String(e)}); showing the flat artwork` })
    .where(eq(schema.designDrafts.id, d.id));
}

// ---- Removing the bot's products ------------------------------------------------

/**
 * Takes every bot design off the shop. "hide" only hides the shop products (they stay in Printful and the
 * admin); "delete" removes them from Printful and the shop for good, a batch per run (Printful rate limit).
 * Returns how many are left to do, and the designs kept because an open order still needs them.
 */
export async function removeBotProducts(mode: "hide" | "delete", limit = 40) {
  const drafts = await db.select().from(schema.designDrafts).where(inArray(schema.designDrafts.status, ["draft", "ready", "emailed", "approved", "failed"]));
  if (mode === "hide") {
    const ids = drafts.map((d) => d.productId).filter((id): id is string => !!id);
    for (let i = 0; i < ids.length; i += 90) await db.update(schema.products).set({ visible: false, updatedAt: new Date() }).where(inArray(schema.products.id, ids.slice(i, i + 90)));
    // Stop the photo work for them too: they count as skipped, but keep their product so they can come back.
    for (let i = 0; i < drafts.length; i += 90)
      await db.update(schema.designDrafts).set({ status: "skipped", decidedAt: new Date(), mockupTask: null, error: null }).where(inArray(schema.designDrafts.id, drafts.slice(i, i + 90).map((d) => d.id)));
    return { left: 0, kept: [] as string[] };
  }
  const kept: string[] = [];
  let done = 0;
  for (const d of drafts) {
    if (done >= limit) break;
    if (d.productId) {
      // An open order still needs its print files: keep it, and say so.
      const reason = await neededByOrder(d.productId);
      if (reason) {
        kept.push(`${findPhrase(d.phraseId)?.h.replace(/\|/g, " ") ?? d.phraseId} (${d.garment}): ${reason}`);
        continue;
      }
      const r = await deleteProducts([d.productId]);
      if (r.kept.length) throw new Error(r.kept[0]);
    } else if (d.printfulProductId) {
      await printful(`/store/products/${d.printfulProductId}`, { method: "DELETE" }).catch((e) => {
        if (!(e instanceof Error && /not found/i.test(e.message))) throw e;
      });
    }
    await db.update(schema.designDrafts).set({ status: "skipped", decidedAt: new Date(), productId: null, mockupTask: null, error: null }).where(eq(schema.designDrafts.id, d.id));
    done++;
  }
  return { left: drafts.length - done - kept.length, kept };
}

// ---- Approve / skip -----------------------------------------------------------

export async function draftsByIds(ids: string[]) {
  if (!ids.length) return [];
  return db.select().from(schema.designDrafts).where(inArray(schema.designDrafts.id, ids.slice(0, 20)));
}

/** Drafts for the admin page, newest first, with each product's first picture (one query). */
export async function draftsForAdmin(filter: { status?: "waiting" | "decided"; category?: string } = {}, limit = 600) {
  const rows = await db
    .select({ d: schema.designDrafts, images: schema.products.images })
    .from(schema.designDrafts)
    .leftJoin(schema.products, eq(schema.products.id, schema.designDrafts.productId))
    .orderBy(desc(schema.designDrafts.createdAt))
    .limit(limit);
  const productIds = rows.map(({ d }) => d.productId).filter((x): x is string => !!x);
  const prices = new Map<string, number>();
  for (let i = 0; i < productIds.length; i += 90) {
    const part = await db
      .select({ p: schema.variants.productId, min: sql<number>`min(${schema.variants.priceCents})` })
      .from(schema.variants)
      .where(inArray(schema.variants.productId, productIds.slice(i, i + 90)))
      .groupBy(schema.variants.productId);
    for (const r of part) prices.set(r.p, Number(r.min));
  }
  return rows
    .filter(({ d }) => (!filter.category || d.category === filter.category) && (!filter.status || (filter.status === "waiting") === WAITING.includes(d.status)))
    .map(({ d, images }) => {
      const first = images?.[0] ?? d.files.dark ?? d.files.light ?? null;
      return { ...d, image: first, priceCents: d.productId ? (prices.get(d.productId) ?? null) : null };
    });
}

/**
 * Forgets failed drafts so their phrases go back into the library (and today's count),
 * then makes them again straight away. Returns what the new batch did.
 */
export async function retryFailedDrafts(now = new Date(), limit = BATCH(), statuses: Draft["status"][] = ["failed"], garment?: Garment) {
  const failed = (await db.select().from(schema.designDrafts).where(inArray(schema.designDrafts.status, statuses))).filter((d) => !garment || d.garment === garment);
  for (const d of failed) {
    if (d.printfulProductId) await printful(`/store/products/${d.printfulProductId}`, { method: "DELETE" }).catch(() => {});
    if (d.productId) await db.delete(schema.products).where(eq(schema.products.id, d.productId));
  }
  for (let i = 0; i < failed.length; i += 50) {
    await db.delete(schema.designDrafts).where(inArray(schema.designDrafts.id, failed.slice(i, i + 50).map((d) => d.id)));
  }
  const made = failed.length ? await makeNextBatch(now, limit) : { made: 0, left: 0, failed: [] as string[] };
  return { cleared: failed.length, ...made };
}

export const WAITING: Draft["status"][] = ["draft", "ready", "emailed"];

/** Approve every waiting draft (optionally one category) in one go. */
export async function approveAllWaiting(categoryId?: string) {
  const waiting = (await db.select().from(schema.designDrafts).where(inArray(schema.designDrafts.status, WAITING))).filter(
    (d) => d.productId && (!categoryId || d.category === categoryId),
  );
  for (let i = 0; i < waiting.length; i += 50) {
    const chunk = waiting.slice(i, i + 50);
    await db.batch([
      db.update(schema.products).set({ visible: true, updatedAt: new Date() }).where(inArray(schema.products.id, chunk.map((d) => d.productId!))),
      db.update(schema.designDrafts).set({ status: "approved", decidedAt: new Date() }).where(inArray(schema.designDrafts.id, chunk.map((d) => d.id))),
    ]);
  }
  return waiting.length;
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
