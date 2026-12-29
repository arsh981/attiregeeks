import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { MENU_PHOTO_SIZES, type MenuPhoto, type MenuPhotoSize, type MenuPhotoUrls } from "@/lib/menu-photo";
import { isUuid } from "./wallet";

const T = schema.menuPhotos;

/** Checks both sizes are small JPEGs (the browser makes them, so don't trust it). */
export function cleanPhoto(input: MenuPhoto): MenuPhoto {
  const clean = (size: MenuPhotoSize) => {
    const b64 = String(input?.[size] ?? "").replace(/^data:image\/jpeg;base64,/, "");
    if (!/^[A-Za-z0-9+/]+=*$/.test(b64)) throw new Error("That photo couldn't be read. Try another one.");
    const buf = Buffer.from(b64, "base64");
    if (buf.subarray(0, 3).toString("hex") !== "ffd8ff") throw new Error("That photo couldn't be read. Try another one.");
    if (buf.length > MENU_PHOTO_SIZES[size].maxBytes) throw new Error("That photo is too big. Try another one.");
    return b64;
  };
  return { small: clean("small"), large: clean("large") };
}

/** Adds or replaces an item's photo. */
export async function saveMenuPhoto(orgId: string, itemId: string, input: MenuPhoto) {
  const photo = cleanPhoto(input);
  const [item] = isUuid(itemId)
    ? await db
        .select({ id: schema.menuItems.id })
        .from(schema.menuItems)
        .where(and(eq(schema.menuItems.id, itemId), eq(schema.menuItems.orgId, orgId)))
    : [];
  if (!item) throw new Error("That item isn't on your menu any more");
  await db
    .insert(T)
    .values({ itemId, orgId, ...photo })
    .onConflictDoUpdate({ target: T.itemId, set: { ...photo, updatedAt: sql`now()` } });
}

export async function removeMenuPhoto(orgId: string, itemId: string) {
  if (isUuid(itemId)) await db.delete(T).where(and(eq(T.itemId, itemId), eq(T.orgId, orgId)));
}

export async function getMenuPhoto(itemId: string, size: MenuPhotoSize): Promise<Buffer | null> {
  const [row] = await db.select({ data: T[size] }).from(T).where(eq(T.itemId, itemId));
  return row ? Buffer.from(row.data, "base64") : null;
}

/** Addresses change with every new photo, so phones can keep each one for good. */
export function photoUrls(itemId: string, updatedAt: Date): MenuPhotoUrls {
  const url = (size: MenuPhotoSize) => `${process.env.BASE_PATH ?? ""}/api/menu-photo/${itemId}/${size}?v=${updatedAt.getTime()}`;
  return { small: url("small"), large: url("large") };
}
