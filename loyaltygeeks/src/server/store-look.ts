import "server-only";
import { cache } from "react";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getCardDesign, STORE_LOGO } from "./card-design";
import { storeTheme } from "@/lib/store-theme";
import { cardImageUrl } from "./wallet";

/** How a business's customer pages look: its logo, banner and colors. Falls back to the wallet card's logo. */
export const getStoreLook = cache(async (orgId: string) => {
  const [design, [own]] = await Promise.all([
    getCardDesign(orgId),
    db
      .select({ at: schema.cardImages.createdAt })
      .from(schema.cardImages)
      .where(and(eq(schema.cardImages.orgId, orgId), eq(schema.cardImages.name, STORE_LOGO.name))),
  ]);
  const card = (name: string) => (design.images.includes(name) ? cardImageUrl(orgId, name, design.version) : null);
  return {
    theme: storeTheme(design),
    logoUrl: own ? cardImageUrl(orgId, STORE_LOGO.name, own.at.getTime()) : card("logo@3x.png"),
    ownLogo: !!own,
    bannerUrl: card("strip@3x.png"),
  };
});
export type StoreLook = Awaited<ReturnType<typeof getStoreLook>>;
