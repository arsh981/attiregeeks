import { beforeEach, describe, expect, it } from "vitest";
import { COLLECTION_BANNERS, originalPicks } from "@/lib/collection-banners";
import { COLLECTIONS, productsIn } from "@/lib/collections";
import { hasCutout } from "@/components/hung-garment";
import { collectionBanner } from "@/server/collection-banner";
import { DEFAULT_THEME, getTheme, mergeTheme, saveTheme, type Theme } from "@/server/theme";
import { uploadKey } from "@/server/media";
import { themeFromForm } from "@/app/admin/theme/actions";
import { resetDb } from "./helpers";

describe("theme settings", () => {
  beforeEach(resetDb);

  it("uses the original look when nothing is saved, with Cloudflare overrides", async () => {
    expect(mergeTheme(null)).toEqual(DEFAULT_THEME);
    expect(mergeTheme(null, { desktopVideo: "https://v.test/a.mp4" }).hero.desktopVideo).toBe("https://v.test/a.mp4");
    expect(await getTheme()).toEqual(DEFAULT_THEME);
  });

  it("keeps saved values over defaults, but blank text falls back", () => {
    const t = mergeTheme({ hero: { desktopVideo: "/uploads/theme/1-x.mp4", buttonText: "  ", bogus: 1 }, featured: { handles: ["a", "b"] }, nope: {} });
    expect(t.hero.desktopVideo).toBe("/uploads/theme/1-x.mp4");
    expect(t.hero.buttonText).toBe(DEFAULT_THEME.hero.buttonText);
    expect(t.look.style).toBe("stone");
    expect(t.hero.rail).toEqual(DEFAULT_THEME.hero.rail);
    expect(t.launches.show).toBe(true);
    expect(t.offer).toEqual({ show: true, percent: 10 });
    expect(t.hero.style).toBe("wardrobe"); // themes saved before this setting existed
    expect(t.featured.handles).toEqual(["a", "b"]);
  });

  it("reads the admin form: ticked products in number order, empty tiles dropped", async () => {
    const f = new FormData();
    f.set("hero.desktopVideo", "/uploads/theme/1-new.mp4");
    f.set("look.style", "night");
    f.set("hero.style", "video");
    f.set("launches.show", "hide");
    f.set("offer.show", "hide");
    f.set("offer.percent", "15");
    f.set("hero.rail", JSON.stringify([{ handle: "tee", colour: "Sage" }, { handle: "cap", colour: "" }]));
    f.append("featured", "tee");
    f.append("featured", "hoodie");
    f.append("featured", "cap");
    f.set("pos:tee", "3");
    f.set("pos:hoodie", "1");
    f.set("featured.count", "8");
    f.set("tile0.slug", "love-t-shirts");
    f.set("tile0.title", "Love");
    f.set("tile1.slug", "");
    f.set("strip.point0", "Made to order");
    f.set("strip.point2", "Free returns");
    const theme = await themeFromForm(f);
    expect(theme.featured.handles).toEqual(["hoodie", "tee", "cap"]);
    expect(theme.featured.count).toBe(8);
    expect(theme.collections.tiles).toEqual([{ slug: "love-t-shirts", title: "Love", image: "" }]);
    expect(theme.strip.points).toEqual(["Made to order", "Free returns"]);

    await saveTheme(theme);
    const saved = await getTheme();
    expect(saved.look.style).toBe("night");
    expect(saved.hero.style).toBe("video");
    expect(saved.launches.show).toBe(false);
    expect(saved.offer).toEqual({ show: false, percent: 15 });
    expect(saved.hero.rail).toEqual([{ handle: "tee", colour: "Sage" }, { handle: "cap", colour: "" }]);
    expect(saved.hero.desktopVideo).toBe("/uploads/theme/1-new.mp4");
    expect(saved.hero.mobileVideo).toBe(DEFAULT_THEME.hero.mobileVideo); // blank box = original
    expect(saved.featured.handles).toEqual(["hoodie", "tee", "cap"]);
  });

  it("goes back to the original rail when every garment is removed", async () => {
    const f = new FormData();
    f.set("hero.rail", "[]");
    expect((await themeFromForm(f)).hero.rail).toEqual(DEFAULT_THEME.hero.rail);
  });

  it("saves only the collection banners that were changed, and falls back to the originals", async () => {
    const f = new FormData();
    f.set("banner.faith.line", "Trust God.");
    f.set("banner.gym-hoodies.line", COLLECTION_BANNERS["gym-hoodies"].line);
    f.set("banner.love-hoodies.line", "");
    f.set("banner.love-hoodies.image", "/uploads/theme/1-love.jpg");
    await saveTheme(await themeFromForm(f));
    const theme = await getTheme();
    expect(Object.keys(theme.banners.changed).sort()).toEqual(["faith", "love-hoodies"]);
    const sold = (slug: string) => COLLECTION_BANNERS[slug].rail!.map(([handle]) => ({ id: handle, handle, title: handle, optionNames: ["Color"], images: [`/${handle}.jpg`] }));
    const banner = (t: Theme, slug: string, products = sold(slug)) => collectionBanner(t, slug, products);
    expect(await banner(theme, "faith")).toMatchObject({ line: "Trust God.", rail: COLLECTION_BANNERS.faith.rail!.map(([handle, colour]) => ({ handle, colour })) });
    expect(await banner(theme, "love-hoodies")).toMatchObject({ line: COLLECTION_BANNERS["love-hoodies"].line, image: "/uploads/theme/1-love.jpg", rail: [] });
    expect(await collectionBanner(theme, "hoodies", [])).toBeNull();
    expect((await banner(theme, "faith", sold("faith").slice(1)))!.rail).toHaveLength(2); // one no longer sold

    f.set("banners.show", "hide");
    await saveTheme(await themeFromForm(f));
    expect(await banner(await getTheme(), "faith")).toBeNull();
  });

  it("shows the products picked for a collection banner", async () => {
    const product = (handle: string) => ({ id: handle, handle, title: handle, optionNames: ["Color"], images: [`/${handle}.jpg`] });
    const f = new FormData();
    f.set("banner.faith.rail", JSON.stringify([{ handle: "holy-spirit-t-shirt", colour: "Black" }, { handle: "blessed-t-shirt", colour: "Oxblood Black" }]));
    f.set("banner.polo-t-shirts.rail", JSON.stringify([{ handle: "attiregeeks-mens-premium-polo", colour: "Navy" }]));
    f.set("banner.love-hoodies.rail", JSON.stringify(originalPicks(COLLECTION_BANNERS["love-hoodies"])));
    await saveTheme(await themeFromForm(f));
    const theme = await getTheme();
    expect(Object.keys(theme.banners.changed).sort()).toEqual(["faith", "polo-t-shirts"]);
    // No ready-made cut-out: the product's photo is cut out in the browser.
    expect((await collectionBanner(theme, "faith", ["holy-spirit-t-shirt", "blessed-t-shirt"].map(product)))!.rail).toEqual([
      { handle: "holy-spirit-t-shirt", title: "holy-spirit-t-shirt", colour: "", photo: "/holy-spirit-t-shirt.jpg" },
      { handle: "blessed-t-shirt", title: "blessed-t-shirt", colour: "Oxblood Black" },
    ]);
    expect((await collectionBanner(theme, "polo-t-shirts", [product("attiregeeks-mens-premium-polo")]))!.image).toBe("/media/banners/polo-navy.webp");
    // Every pick is gone: back to the original.
    expect((await collectionBanner(theme, "polo-t-shirts", []))!.image).toBe("/media/banners/polo.webp");
    expect((await collectionBanner(theme, "faith", [product("attiregeeks-originals")]))!.rail).toHaveLength(1);
  });

  it("keeps banner changes saved before products could be picked", () => {
    expect(mergeTheme({ banners: { show: true, changed: { faith: { line: "Hi", image: "" } } } }).banners.changed.faith).toEqual({ line: "Hi", image: "", rail: [] });
  });

  it("puts newer products of a collection first", () => {
    const p = (handle: string, tags: string[] = [], productType = "") => ({ handle, tags, productType });
    const c = COLLECTIONS.find((c) => c.slug === "polo-t-shirts")!;
    expect(productsIn(c, [p("attiregeeks-mens-premium-polo"), p("new", [], "Polo T-Shirts"), p("tagged", ["polo-t-shirts"]), p("other")]).map((x) => x.handle)).toEqual(["new", "tagged", "attiregeeks-mens-premium-polo"]);
  });

  it("has a banner for every collection, with a cut-out for everything on its rail", () => {
    for (const c of COLLECTIONS) {
      const banner = COLLECTION_BANNERS[c.slug];
      expect(banner?.image || banner?.rail?.length, c.slug).toBeTruthy();
      for (const [handle, colour] of banner.rail ?? []) {
        expect(hasCutout(handle, colour), `${handle} ${colour}`).toBe(true);
        expect(c.handles).toContain(handle);
      }
    }
  });

  it("names uploads safely and refuses other file types", () => {
    expect(uploadKey("My Hero Video (2).MP4", 5)).toEqual({ key: "theme/5-my-hero-video-2.mp4", contentType: "video/mp4" });
    expect(uploadKey("evil.html")).toBeNull();
    expect(uploadKey("x.svg")).toBeNull();
  });
});

describe("tracking codes", () => {
  beforeEach(resetDb);

  it("defaults to the Shopify IDs, saves new ones, and turns an emptied box off", async () => {
    const { trackingIds } = await import("@/components/analytics");
    expect(await trackingIds()).toEqual({ ga: "G-1V0C74P3Y6", ads: "AW-17501535170", meta: "2000468010712008" });
    const f = new FormData();
    f.set("tracking.ga", "G-NEW12345");
    f.set("tracking.ads", "");
    f.set("tracking.meta", "123456789");
    await saveTheme(await themeFromForm(f));
    expect(await trackingIds()).toEqual({ ga: "G-NEW12345", ads: null, meta: "123456789" });
  });

  it("refuses anything that isn't an ID (it goes into a script)", async () => {
    const f = new FormData();
    f.set("tracking.ga", "G-1');alert(1);//");
    await expect(themeFromForm(f)).rejects.toThrow();
  });
});
