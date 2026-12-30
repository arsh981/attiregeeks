import { beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { GET } from "@/app/api/wallet/image/[org]/[name]/route";
import { DEFAULT_COLORS, imageNamesFor, STORE_LOGO } from "@/lib/card-design";
import { contrast, storeTheme } from "@/lib/store-theme";
import { getCardDesign, removeStoreLogo, saveCardDesign, saveStoreLogo } from "@/server/card-design";
import { createBusiness } from "@/server/onboarding";
import { getStoreLook } from "@/server/store-look";

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const navy = { backgroundColor: "#00256b", textColor: "#ffffff", labelColor: "#ffc21a" };

describe("store colors", () => {
  it("stay readable whatever the card colors are", () => {
    const pairs = ["#00256b", "#ffc21a", "#ffffff", "#000000", "#808080", "#ff0000"];
    for (const backgroundColor of pairs)
      for (const textColor of pairs) {
        const t = storeTheme({ backgroundColor, textColor, labelColor: "#ffc21a" });
        for (const c of [t["--store-ink"], t["--store-label"]]) expect(contrast(c, t["--store-bg"])).toBeGreaterThanOrEqual(4.5);
        expect(contrast(t["--color-brand-600"], "#ffffff")).toBeGreaterThanOrEqual(4.5);
        expect(contrast(t["--color-brand-700"], t["--color-brand-50"])).toBeGreaterThanOrEqual(4.5);
      }
  });

  it("uses the business's own color, and a dark one until it picks", () => {
    expect(storeTheme(navy)).toMatchObject({ "--store-bg": "#00256b", "--store-label": "#ffc21a", "--color-brand-600": "#00256b" });
    expect(storeTheme(DEFAULT_COLORS)["--store-bg"]).toBe("#1f1430");
  });
});

describe("store logo", () => {
  let org: string;
  beforeAll(async () => {
    org = (await createBusiness({ businessName: "Logo Cafe", locationName: "Main", ownerName: "Owner", email: `${randomUUID()}@x.test`, password: "password123" })).org.id;
  });
  const fetchLogo = (id: string) => GET(new Request("http://x"), { params: Promise.resolve({ org: id, name: STORE_LOGO.name }) });

  it("starts with the wallet card's logo, then uses its own, and goes back", async () => {
    expect((await getStoreLook(org)).logoUrl).toBeNull();
    await saveCardDesign(org, { colors: navy, images: Object.fromEntries(imageNamesFor("logo").map((n) => [n, PNG])) });
    expect(await getStoreLook(org)).toMatchObject({ ownLogo: false, logoUrl: expect.stringContaining("logo@3x.png") });

    const { version } = await getCardDesign(org);
    await saveStoreLogo(org, `data:image/png;base64,${PNG}`);
    const first = await getStoreLook(org);
    expect(first).toMatchObject({ ownLogo: true, logoUrl: expect.stringContaining(STORE_LOGO.name) });
    expect((await getCardDesign(org)).version).toBe(version); // wallet cards don't refresh for it
    expect((await fetchLogo(org)).headers.get("content-type")).toBe("image/png");
    await new Promise((r) => setTimeout(r, 5));
    await saveStoreLogo(org, PNG);
    expect((await getStoreLook(org)).logoUrl).not.toBe(first.logoUrl);

    // Saving the wallet card leaves the page's own logo alone.
    await saveCardDesign(org, { colors: navy, remove: ["logo"] });
    expect((await getStoreLook(org)).ownLogo).toBe(true);
    await removeStoreLogo(org);
    expect((await getStoreLook(org)).logoUrl).toBeNull();
    expect((await fetchLogo(org)).status).toBe(404);
  });

  it("only takes PNGs of a sensible size", async () => {
    await expect(saveStoreLogo(org, Buffer.from("<svg onload=x>").toString("base64"))).rejects.toThrow("couldn't be read");
    const big = Buffer.concat([Buffer.from(PNG, "base64"), Buffer.alloc(STORE_LOGO.maxBytes)]).toString("base64");
    await expect(saveStoreLogo(org, big)).rejects.toThrow("too big");
  });
});
