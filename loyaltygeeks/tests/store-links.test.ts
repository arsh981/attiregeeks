import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db, schema } from "@/db";
import { locationLink } from "@/lib/loyalty";
import { createBusiness } from "@/server/onboarding";
import { purgeDeletedBusinesses } from "@/server/platform";
import { findStore } from "@/server/queries";
import { findLocation, findOrg, redirectToCurrent, renameLocation, renameOrg } from "@/server/store-links";

const make = (businessName: string, locationName = "Main") =>
  createBusiness({ businessName, locationName, ownerName: "O", email: `${randomUUID()}@links.test`, password: "password1" });
const renameO = (id: string, name: string, link: string | null = null) => db.transaction((tx) => renameOrg(tx, id, name, link));
const renameL = (org: { id: string; name: string }, id: string, name: string, link: string | null = null) =>
  db.transaction((tx) => renameLocation(tx, org, id, name, link));
const uniq = (name: string) => `${name} ${randomUUID().slice(0, 8)}`;

describe("names in customer links", () => {
  it("leaves the business name out of the location's part", () => {
    expect(locationLink("Great Choice Meats", "Great Choice Meats Burnaby")).toBe("burnaby");
    expect(locationLink("Great Choice Meats", "Burnaby")).toBe("burnaby");
    expect(locationLink("Great Choice", "Great Choice")).toBe("great-choice");
  });

  it("follows a new business name, and the old link still opens it", async () => {
    const [a, b] = [uniq("Admin"), uniq("Meats")];
    const { org } = await make(a);
    await renameO(org.id, b, org.slug); // the form sends the unchanged link back
    const now = await findOrg(b.toLowerCase().replace(" ", "-"));
    expect(now?.id).toBe(org.id);
    expect((await findOrg(org.slug))?.slug).toBe(now!.slug);
    // Going back frees nothing for others and keeps both links working.
    await renameO(org.id, a, now!.slug);
    expect((await findOrg(org.slug))?.slug).toBe(org.slug);
    expect((await findOrg(now!.slug))?.id).toBe(org.id);
  });

  it("keeps a link the owner chose, and refuses one in use or used before", async () => {
    const { org } = await make(uniq("Cafe"));
    const chosen = `my-${randomUUID().slice(0, 8)}`;
    await renameO(org.id, org.name, chosen);
    await renameO(org.id, uniq("Bistro"), chosen);
    expect((await findOrg(org.slug))?.slug).toBe(chosen);
    const { org: other } = await make(uniq("Other"));
    await expect(renameO(other.id, other.name, chosen)).rejects.toThrow("already taken");
    await expect(renameO(other.id, other.name, org.slug)).rejects.toThrow("already taken");
    await expect(renameO(other.id, other.name, "!!!")).rejects.toThrow("letters or numbers");
    // A new business with the old name gets its own link.
    expect((await make(org.name)).org.slug).toBe(`${org.slug}-2`);
  });

  it("follows a location's name and still counts sign-ups from its printed QR code", async () => {
    const { org, loc } = await make(uniq("Chain"));
    await renameL(org, loc.id, "Burnaby", "main");
    expect((await findLocation(org.id, "main"))?.slug).toBe("burnaby");
    expect((await findStore(org.id, "main"))?.id).toBe(loc.id);
    await expect(renameL(org, loc.id, "Burnaby", "join")).rejects.toThrow("already taken");
    const { org: other } = await make(uniq("Else"), "Else");
    expect(await findLocation(other.id, "burnaby")).toBeNull();
    await expect(renameL(other, loc.id, "Stolen")).rejects.toThrow("not found");
  });

  it("never reuses the links of an erased business", async () => {
    const { org } = await make(uniq("Gone"));
    await renameO(org.id, uniq("Gone later"));
    const [{ slug }] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, org.id));
    await db.update(schema.organizations).set({ deletedAt: sql`now() - interval '3 months'` }).where(eq(schema.organizations.id, org.id));
    expect(await findOrg(org.slug)).toBeNull();
    await purgeDeletedBusinesses();
    const { org: next } = await make(uniq("Next"));
    await expect(renameO(next.id, next.name, org.slug)).rejects.toThrow("already taken");
    await expect(renameO(next.id, next.name, slug)).rejects.toThrow("already taken");
  });

  it("keeps the rest of the address when it redirects", () => {
    try {
      redirectToCurrent("/s/a/join", { store: "main", ref: "12", x: undefined });
    } catch (e) {
      expect((e as { digest: string }).digest).toContain("/s/a/join?store=main&ref=12;307");
    }
    expect.assertions(1);
  });
});
