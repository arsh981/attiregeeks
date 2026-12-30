import { beforeEach, describe, expect, it } from "vitest";
import { db, schema } from "@/db";
import { labelPhotos } from "@/lib/photos";
import { newestFirst } from "@/server/catalog";
import { resetDb } from "./helpers";

describe("photo labels", () => {
  const fronts = [
    { colour: "Red", front: "/m/tee-red-front-1a.jpg?v=1" },
    { colour: "Heather Red", front: "/m/tee-heather-red-front-2b.jpg?v=1" },
  ];

  it("reads the colour and side, without mixing up Red and Heather Red", () => {
    const images = [fronts[1].front, "/m/tee-heather-red-back-3c.jpg?v=1", "/m/tee-red-left-4d.jpg", "/m/size-chart.png"];
    expect(labelPhotos(images, fronts)).toEqual([
      { src: images[0], colour: "Heather Red", view: "front" },
      { src: images[1], colour: "Heather Red", view: "back" },
      { src: images[2], colour: "Red", view: "left" },
      { src: images[3], colour: null, view: null },
      // A colour whose photo isn't in the product's list is still shown.
      { src: fronts[0].front, colour: "Red", view: "front" },
    ]);
  });

  it("shows each photo once", () => {
    expect(labelPhotos([fronts[0].front, fronts[0].front], fronts)).toHaveLength(2);
  });
});

describe("newest launches", () => {
  beforeEach(async () => {
    await resetDb();
    await db.delete(schema.designDrafts);
  });

  it("dates a bot design from its approval, and other products from when they were added", async () => {
    const add = (handle: string, day: string) => ({ handle, title: handle, createdAt: new Date(day) });
    const rows = await db
      .insert(schema.products)
      .values([add("imported", "2026-12-11"), add("synced", "2026-12-21"), add("design", "2026-12-19"), add("undecided", "2026-12-20")])
      .returning();
    const id = (h: string) => rows.find((r) => r.handle === h)!.id;
    const draft = (handle: string, status: "approved" | "ready", decidedAt: Date | null) => ({ day: "2026-12-19", category: "gym", phraseId: handle, layout: "x", garment: "tee" as const, serial: 1, productId: id(handle), status, decidedAt });
    await db.insert(schema.designDrafts).values([draft("design", "approved", new Date("2026-12-22")), draft("undecided", "ready", null)]);
    expect((await newestFirst(rows)).map((p) => p.handle)).toEqual(["design", "synced", "undecided", "imported"]);
  });
});
