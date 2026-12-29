import type { CSSProperties } from "react";
import { Bodoni_Moda } from "next/font/google";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { DEFAULT_COLORS } from "@/lib/card-design";
import { storeTheme } from "@/lib/store-theme";
import { getStoreLook } from "@/server/store-look";

const display = Bodoni_Moda({ variable: "--font-store", subsets: ["latin"] });

/** Puts the business's own colors on all of its customer pages. */
export default async function StoreLayout({ children, params }: LayoutProps<"/s/[org]">) {
  const { org: slug } = await params;
  const [org] = await db.select({ id: schema.organizations.id }).from(schema.organizations).where(eq(schema.organizations.slug, slug));
  const theme = org ? (await getStoreLook(org.id)).theme : storeTheme(DEFAULT_COLORS);
  return (
    <div className={`${display.variable} min-h-screen bg-white`} style={theme as CSSProperties}>
      {children}
      <footer className="py-10 text-center text-xs text-slate-500">
        Powered by <span className="font-semibold">LoyaltyGeeks</span>
      </footer>
    </div>
  );
}
