import { beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { GET } from "@/app/api/menu-photo/[item]/[size]/route";
import { MENU_PHOTO_SIZES } from "@/lib/menu-photo";
import { cleanPhoto, removeMenuPhoto, saveMenuPhoto } from "@/server/menu-photos";
import { createBusiness } from "@/server/onboarding";
import { getMenu } from "@/server/queries";

const jpeg = (body: string, bytes = 50) => Buffer.concat([Buffer.from("ffd8ffe0", "hex"), Buffer.alloc(bytes, body)]).toString("base64");
const photo = { small: jpeg("s"), large: jpeg("l") };
const fetchPhoto = (item: string, size: string) => GET(new Request("http://x"), { params: Promise.resolve({ item, size }) });

const business = async () =>
  (await createBusiness({ businessName: "Photo Cafe", locationName: "Main", ownerName: "Owner", email: `${randomUUID()}@x.test`, password: "password123" })).org.id;

describe("menu photos", () => {
  let org: string, other: string, item: string;
  beforeAll(async () => {
    [org, other] = [await business(), await business()];
    [{ id: item }] = await db.insert(schema.menuItems).values({ orgId: org, name: "Samosa", priceCents: 300 }).returning();
  });

  it("only takes small JPEGs", () => {
    expect(cleanPhoto({ small: `data:image/jpeg;base64,${photo.small}`, large: photo.large })).toEqual(photo);
    expect(() => cleanPhoto({ ...photo, small: Buffer.from("<svg onload=x>").toString("base64") })).toThrow("couldn't be read");
    expect(() => cleanPhoto({ ...photo, large: "" })).toThrow("couldn't be read");
    expect(() => cleanPhoto({ ...photo, small: jpeg("s", MENU_PHOTO_SIZES.small.maxBytes) })).toThrow("too big");
  });

  it("saves, replaces with a new address, serves and removes", async () => {
    expect((await getMenu(org)).items[0].photo).toBeNull();
    await saveMenuPhoto(org, item, photo);
    const first = (await getMenu(org, true)).items[0].photo!;
    expect(first.small).toContain(`/api/menu-photo/${item}/small?v=`);
    await new Promise((r) => setTimeout(r, 5));
    await saveMenuPhoto(org, item, { ...photo, large: jpeg("n") });
    expect((await getMenu(org)).items[0].photo!.small).not.toBe(first.small);

    const res = await fetchPhoto(item, "large");
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(Buffer.from(await res.arrayBuffer()).toString("base64")).toBe(jpeg("n"));
    for (const [i, s] of [[item, "huge"], [item, "toString"], ["nope", "small"], [randomUUID(), "small"]]) expect((await fetchPhoto(i, s)).status).toBe(404);

    await removeMenuPhoto(org, item);
    expect((await getMenu(org)).items[0].photo).toBeNull();
  });

  it("can't touch another business's items, and goes when the item goes", async () => {
    await expect(saveMenuPhoto(other, item, photo)).rejects.toThrow("isn't on your menu");
    await saveMenuPhoto(org, item, photo);
    await removeMenuPhoto(other, item);
    expect((await getMenu(org)).items[0].photo).not.toBeNull();
    await db.delete(schema.menuItems).where(eq(schema.menuItems.id, item));
    expect((await fetchPhoto(item, "small")).status).toBe(404);
  });
});
