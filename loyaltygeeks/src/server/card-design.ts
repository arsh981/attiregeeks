import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";

/**
 * Each business's wallet card look: three colors plus an optional logo and banner image.
 * Images are resized in the browser to the exact sizes Apple and Google want and stored
 * as base64 PNGs (they're small), so nothing else needs to be set up to host them.
 */

import {
  CARD_IMAGE_SPECS,
  STORE_LOGO,
  DEFAULT_DESIGN,
  imageNamesFor,
  isCardImageName,
  isBarcodeFormat,
  isHexColor,
  type BarcodeFormat,
  type CardColors,
  type CardDesign,
  type CardImageKind,
  type CardImageName,
} from "@/lib/card-design";

export * from "@/lib/card-design";

const MAX_IMAGE_BYTES = 2_000_000;

/** Checks an upload is a base64 PNG of a sensible size. Returns the cleaned base64. */
export function cleanPngBase64(input: string): string {
  const b64 = input.replace(/^data:image\/png;base64,/, "").trim();
  if (!/^[A-Za-z0-9+/]+=*$/.test(b64)) throw new Error("That image couldn't be read");
  const buf = Buffer.from(b64, "base64");
  if (buf.length > MAX_IMAGE_BYTES) throw new Error("That image is too big. Try a smaller one.");
  if (buf.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") throw new Error("That image couldn't be read");
  return b64;
}

/** The card look for a business. Falls back to the default look if nothing is saved (or the tables aren't there yet). */
export async function getCardDesign(orgId: string): Promise<CardDesign> {
  try {
    const [[row], imgs] = await Promise.all([
      db.select().from(schema.cardDesigns).where(eq(schema.cardDesigns.orgId, orgId)),
      db.select({ name: schema.cardImages.name }).from(schema.cardImages).where(eq(schema.cardImages.orgId, orgId)),
    ]);
    const images = imgs.map((i) => i.name);
    if (!row) return { ...DEFAULT_DESIGN, images };
    return {
      backgroundColor: row.backgroundColor,
      textColor: row.textColor,
      labelColor: row.labelColor,
      barcode: isBarcodeFormat(row.barcode) ? row.barcode : "qr",
      version: row.updatedAt.getTime(),
      images,
    };
  } catch (e) {
    console.error("[card-design] using default look", (e as Error).message);
    return DEFAULT_DESIGN;
  }
}

/** Uploaded image files for a business, as name -> PNG bytes. */
export async function getCardImageFiles(orgId: string, names?: (CardImageName | typeof STORE_LOGO.name)[]): Promise<Record<string, Buffer>> {
  try {
    const rows = await db
      .select()
      .from(schema.cardImages)
      .where(and(eq(schema.cardImages.orgId, orgId), names ? inArray(schema.cardImages.name, names) : undefined));
    return Object.fromEntries(rows.map((r) => [r.name, Buffer.from(r.data, "base64")]));
  } catch {
    return {};
  }
}

/** Adds or replaces the ordering page's own logo. Wallet cards keep theirs. */
export async function saveStoreLogo(orgId: string, png: string) {
  const data = cleanPngBase64(png);
  if (Buffer.byteLength(data, "base64") > STORE_LOGO.maxBytes) throw new Error("That logo is too big. Try a simpler or smaller image.");
  await db
    .insert(schema.cardImages)
    .values({ orgId, name: STORE_LOGO.name, data })
    .onConflictDoUpdate({ target: [schema.cardImages.orgId, schema.cardImages.name], set: { data, createdAt: sql`now()` } });
}

export async function removeStoreLogo(orgId: string) {
  await db.delete(schema.cardImages).where(and(eq(schema.cardImages.orgId, orgId), eq(schema.cardImages.name, STORE_LOGO.name)));
}

export type CardDesignInput = {
  colors: CardColors;
  /** QR code or barcode; left out keeps what's saved. */
  barcode?: BarcodeFormat;
  /** New images by file name (base64 PNG); a kind left out is kept as it is. */
  images?: Partial<Record<CardImageName, string>>;
  /** Image kinds to remove (back to the default). */
  remove?: CardImageKind[];
};

/** Saves the card look and makes every wallet card of this business refresh. */
export async function saveCardDesign(orgId: string, input: CardDesignInput) {
  const { colors } = input;
  for (const c of [colors.backgroundColor, colors.textColor, colors.labelColor]) {
    if (!isHexColor(c)) throw new Error("Pick each color from the color picker");
  }
  if (input.barcode !== undefined && !isBarcodeFormat(input.barcode)) throw new Error("Pick QR code or barcode");
  const barcode = input.barcode ? { barcode: input.barcode } : {};
  const images = Object.entries(input.images ?? {}).filter(([, v]) => v) as [CardImageName, string][];
  for (const [name] of images) if (!isCardImageName(name)) throw new Error("Unknown card image");
  // A logo or banner upload must come with every size, so the card never mixes old and new.
  for (const kind of ["logo", "banner"] as const) {
    const got = images.filter(([n]) => CARD_IMAGE_SPECS[n].from === kind).length;
    if (got && got !== imageNamesFor(kind).length) throw new Error("The image didn't upload completely. Try again.");
  }
  const cleaned = images.map(([name, data]) => ({ orgId, name, data: cleanPngBase64(data) }));

  await db.transaction(async (tx) => {
    await tx
      .insert(schema.cardDesigns)
      .values({ orgId, ...colors, ...barcode })
      .onConflictDoUpdate({ target: schema.cardDesigns.orgId, set: { ...colors, ...barcode, updatedAt: sql`now()` } });
    const replace = new Set<CardImageKind>(input.remove ?? []);
    for (const { name } of cleaned) replace.add(CARD_IMAGE_SPECS[name as CardImageName].from);
    for (const kind of replace) {
      await tx.delete(schema.cardImages).where(and(eq(schema.cardImages.orgId, orgId), inArray(schema.cardImages.name, imageNamesFor(kind))));
    }
    if (cleaned.length) await tx.insert(schema.cardImages).values(cleaned);
    // Apple Wallet asks "what changed since…"; mark every card so phones download the new look.
    await tx.update(schema.customers).set({ walletUpdatedAt: sql`now()` }).where(eq(schema.customers.orgId, orgId));
  });
}
