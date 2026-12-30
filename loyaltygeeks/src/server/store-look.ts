import "server-only";
import { cache } from "react";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getCardDesign, STORE_LOGO } from "./card-design";
import { storeTheme } from "@/lib/store-theme";
import { cardImageUrl } from "./wallet";

/** How a business's customer pages look: its logo and colors. Falls back to the wallet card's logo. */
export const getStoreLook = cache(async (orgId: string) => {
  const [design, [own]] = await Promise.all([
    getCardDesign(orgId),
    db
      .select({ at: schema.cardImages.createdAt })
      .from(schema.cardImages)
      .where(and(eq(schema.cardImages.orgId, orgId), eq(schema.cardImages.name, STORE_LOGO.name))),
  ]);
  const cardLogo = design.images.includes("logo@3x.png") ? cardImageUrl(orgId, "logo@3x.png", design.version) : null;
  return {
    theme: storeTheme(design),
    logoUrl: own ? cardImageUrl(orgId, STORE_LOGO.name, own.at.getTime()) : cardLogo,
    ownLogo: !!own,
  };
});
export type StoreLook = Awaited<ReturnType<typeof getStoreLook>>;
