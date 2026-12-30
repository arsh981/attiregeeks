"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin-auth";
import { COLLECTION_BANNERS, originalPicks } from "@/lib/collection-banners";
import { cleanChannelLink } from "@/lib/whatsapp-channel";
import { DEFAULT_THEME, resetTheme, saveTheme, themeSchema, type Theme } from "@/server/theme";
import type { ActionState } from "../actions";

const str = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

/** The rail picker sends its list as JSON. An empty or missing list means the original one. */
function railFromForm(form: FormData, name: string): Theme["hero"]["rail"] {
  const rail = JSON.parse(str(form, name) || "[]");
  return Array.isArray(rail) ? rail : [];
}

/** Reads the Theme form (see page.tsx for the field names). */
export async function themeFromForm(form: FormData): Promise<Theme> {
  // Featured: ticked products, ordered by the number next to them (then by list order).
  const picked = form.getAll("featured").map(String);
  const handles = picked
    .map((h, i) => ({ h, i, pos: Number(form.get(`pos:${h}`)) || 999 }))
    .sort((a, b) => a.pos - b.pos || a.i - b.i)
    .map((x) => x.h);

  const tiles = [];
  for (let i = 0; i < 9; i++) {
    const slug = str(form, `tile${i}.slug`);
    if (!slug) continue;
    tiles.push({ slug, title: str(form, `tile${i}.title`), image: str(form, `tile${i}.image`) });
  }

  // Only what differs from the original is saved.
  const changed: Theme["banners"]["changed"] = {};
  for (const [slug, original] of Object.entries(COLLECTION_BANNERS)) {
    const line = str(form, `banner.${slug}.line`);
    const image = str(form, `banner.${slug}.image`);
    const picked = railFromForm(form, `banner.${slug}.rail`);
    const rail = picked.map((i) => `${i.handle}|${i.colour}`).join() === originalPicks(original).map((i) => `${i.handle}|${i.colour}`).join() ? [] : picked;
    if ((line && line !== original.line) || image || rail.length) changed[slug] = { line: line === original.line ? "" : line, image, rail };
  }

  const rail = railFromForm(form, "hero.rail");
  return themeSchema.parse({
    brand: { logo: str(form, "brand.logo"), favicon: str(form, "brand.favicon"), appleIcon: str(form, "brand.appleIcon") },
    announcement: { text: str(form, "announcement.text"), link: str(form, "announcement.link") },
    look: { style: form.get("look.style") === "night" ? "night" : "stone" },
    hero: {
      style: form.get("hero.style") === "video" ? "video" : "wardrobe",
      rail: rail.length ? rail : DEFAULT_THEME.hero.rail,
      desktopVideo: str(form, "hero.desktopVideo"),
      mobileVideo: str(form, "hero.mobileVideo"),
      poster: str(form, "hero.poster"),
      buttonText: str(form, "hero.buttonText"),
      buttonLink: str(form, "hero.buttonLink"),
    },
    strip: {
      eyebrow: str(form, "strip.eyebrow"),
      title: str(form, "strip.title"),
      primaryText: str(form, "strip.primaryText"),
      primaryLink: str(form, "strip.primaryLink"),
      secondaryText: str(form, "strip.secondaryText"),
      secondaryLink: str(form, "strip.secondaryLink"),
      points: [0, 1, 2].map((i) => str(form, `strip.point${i}`)).filter(Boolean),
    },
    launches: { show: form.get("launches.show") !== "hide" },
    offer: {
      show: form.get("offer.show") !== "hide",
      percent: Math.min(50, Math.max(1, Math.round(Number(form.get("offer.percent"))) || DEFAULT_THEME.offer.percent)),
    },
    whatsapp: { channel: cleanChannelLink(str(form, "whatsapp.channel")) },
    featured: {
      title: str(form, "featured.title"),
      handles,
      count: Math.min(24, Math.max(1, Number(form.get("featured.count")) || 4)),
      buttonText: str(form, "featured.buttonText"),
      buttonLink: str(form, "featured.buttonLink"),
    },
    collections: { title: str(form, "collections.title"), tiles },
    banners: { show: form.get("banners.show") !== "hide", changed },
    tracking: { ga: str(form, "tracking.ga") || "off", ads: str(form, "tracking.ads") || "off", meta: str(form, "tracking.meta") || "off" },
  });
}

export async function saveThemeAction(_: ActionState, form: FormData): Promise<ActionState> {
  await requireAdmin();
  let theme: Theme;
  try {
    theme = await themeFromForm(form);
  } catch (e) {
    const issue = (e as { issues?: { path: (string | number)[]; message: string }[] }).issues?.[0];
    return { error: issue ? issue.message : "Couldn't read the form." };
  }
  await saveTheme(theme);
  revalidatePath("/", "layout");
  return { ok: "Saved. The shop shows it now (refresh attiregeeks.com)." };
}

export async function resetThemeAction() {
  await requireAdmin();
  await resetTheme();
  revalidatePath("/", "layout");
}
