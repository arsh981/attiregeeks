import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_THEME, getTheme, mergeTheme, saveTheme } from "@/server/theme";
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
    expect(t.featured.handles).toEqual(["a", "b"]);
  });

  it("reads the admin form: ticked products in number order, empty tiles dropped", async () => {
    const f = new FormData();
    f.set("hero.desktopVideo", "/uploads/theme/1-new.mp4");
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
    expect(saved.hero.desktopVideo).toBe("/uploads/theme/1-new.mp4");
    expect(saved.hero.mobileVideo).toBe(DEFAULT_THEME.hero.mobileVideo); // blank box = original
    expect(saved.featured.handles).toEqual(["hoodie", "tee", "cap"]);
  });

  it("names uploads safely and refuses other file types", () => {
    expect(uploadKey("My Hero Video (2).MP4", 5)).toEqual({ key: "theme/5-my-hero-video-2.mp4", contentType: "video/mp4" });
    expect(uploadKey("evil.html")).toBeNull();
    expect(uploadKey("x.svg")).toBeNull();
  });
});
