import "server-only";
import { COLLECTION_BANNERS, type CollectionBanner } from "@/lib/collection-banners";
import { hasCutout } from "@/components/hung-garment";
import { colourPhotos } from "./catalog";
import type { Theme } from "./theme";

type Product = { id: string; handle: string; title: string; optionNames: string[]; images: string[] };
export type ShownBanner = { line: string; tone?: CollectionBanner["tone"]; image?: string; rail: { handle: string; colour: string; title: string; photo?: string }[] };

/**
 * What a collection's banner shows, with the owner's changes from /admin/theme, or null when it has none or
 * banners are off. An uploaded picture wins, then the products picked, then the original. Products no longer
 * sold are left out, and a colour that's gone falls back to the product's first.
 */
export async function collectionBanner(theme: Theme, slug: string, products: Product[]): Promise<ShownBanner | null> {
  const original = COLLECTION_BANNERS[slug];
  if (!theme.banners.show || !original) return null;
  const changed = theme.banners.changed[slug];
  const shown = { line: changed?.line || original.line, tone: original.tone };
  if (changed?.image) return { ...shown, image: changed.image, rail: [] };

  const byHandle = new Map(products.map((p) => [p.handle, p]));
  const sold = (list: { handle: string; colour: string }[]) => list.filter((i) => byHandle.has(i.handle));
  const picked = sold(changed?.rail ?? []);
  if (original.image && !picked.length) return { ...shown, image: original.image, rail: [] };

  const items = picked.length ? picked : sold((original.rail ?? []).map(([handle, colour]) => ({ handle, colour })));
  const ready = (i: { handle: string; colour: string }) => (original.image ? !!original.photos?.[`${i.handle}|${i.colour}`] : hasCutout(i.handle, i.colour));
  const unready = items.filter((i) => !ready(i)).map((i) => byHandle.get(i.handle)!);
  const photos = unready.length ? await colourPhotos(unready, unready.map((p) => p.id)) : new Map<string, { colour: string; photo: string }[]>();
  const rail: ShownBanner["rail"] = items.flatMap((i) => {
    const p = byHandle.get(i.handle)!;
    if (ready(i)) return [{ ...i, title: p.title }];
    const colours = photos.get(p.id) ?? [];
    const c = colours.find((c) => c.colour === i.colour) ?? colours[0];
    return c ? [{ handle: i.handle, title: p.title, ...c }] : [];
  });
  if (!original.image) return { ...shown, rail };
  const [first] = rail;
  return { ...shown, image: first ? (original.photos?.[`${first.handle}|${first.colour}`] ?? first.photo) : original.image, rail: [] };
}
