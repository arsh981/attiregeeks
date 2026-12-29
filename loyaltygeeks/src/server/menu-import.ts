import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { cleanImportItem, hasPrice, itemKey, MENU_IMPORT_BATCH, planCloverMenu, type MenuImportItem, type MenuImportPlan } from "@/lib/menu-import";
import { CloverApiError, fetchCloverItems, getCloverConnections } from "./clover";

/** An imported item, and the item already on the menu it matches (null when it's new). */
export type MenuImportRow = { item: MenuImportItem; matchId: string | null };
export type MenuImportResult = { added: number; updated: number; kept: number };

export async function loadCloverMenu(orgId: string, locationId: string): Promise<MenuImportPlan> {
  const conn = (await getCloverConnections(orgId)).find((c) => c.locationId === locationId);
  if (!conn) throw new Error("That location isn't connected to Clover");
  try {
    return planCloverMenu(await fetchCloverItems(conn));
  } catch (e) {
    if (e instanceof CloverApiError) {
      console.error("[menu import]", e.message);
      if (e.status === 401 || e.status === 403) {
        throw new Error(
          "Clover hasn't allowed LoyaltyGeeks to read this store's menu. In Clover, uninstall LoyaltyGeeks and install it again, then press Connect Clover on the POS integrations page.",
        );
      }
      throw new Error("Clover didn't answer. Please try again in a minute.");
    }
    throw e;
  }
}

/**
 * Save one batch. Safe to run again with the same items: a new item whose name and category are
 * on the menu by now is kept as it is. `update` also brings matched items up to date, but never
 * shows or hides them, and never clears details the import doesn't have.
 */
export async function importMenuItems(orgId: string, input: MenuImportRow[], opts: { update: boolean }): Promise<MenuImportResult> {
  if (!Array.isArray(input) || input.length > MENU_IMPORT_BATCH) throw new Error("Too many items in one go");
  // The items come from the browser, so check everything again.
  const rows = input.map((r) => {
    const item = cleanImportItem(r.item);
    if (!item) throw new Error("An item isn't valid");
    return { item, matchId: typeof r.matchId === "string" ? r.matchId : null };
  });
  const result: MenuImportResult = { added: 0, updated: 0, kept: 0 };
  const { menuCategories: cat, menuItems: mi } = schema;

  await db.transaction(async (tx) => {
    // One import at a time per business, so a double click can't add items twice.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"menu-import:" + orgId}))`);
    const cats = await tx.select().from(cat).where(eq(cat.orgId, orgId));
    const catIds = new Map(cats.map((c) => [itemKey(c.name, null), c.id]));
    const catNames = new Map(cats.map((c) => [c.id, c.name]));
    let nextSort = Math.max(0, ...cats.map((c) => c.sortOrder)) + 1;
    const existing = await tx.select({ id: mi.id, name: mi.name, categoryId: mi.categoryId }).from(mi).where(eq(mi.orgId, orgId));
    const ids = new Set(existing.map((e) => e.id));
    const keys = new Set(existing.map((e) => itemKey(e.name, e.categoryId ? catNames.get(e.categoryId) : null)));

    const categoryId = async (name: string | null) => {
      if (!name) return null;
      const k = itemKey(name, null);
      if (!catIds.has(k)) {
        const [c] = await tx.insert(cat).values({ orgId, name, sortOrder: nextSort++ }).returning();
        catIds.set(k, c.id);
      }
      return catIds.get(k)!;
    };

    const fresh: (typeof mi.$inferInsert)[] = [];
    for (const { item, matchId } of rows) {
      if (matchId && ids.has(matchId)) {
        if (!opts.update) {
          result.kept++;
          continue;
        }
        const priced = hasPrice(item);
        const set = {
          ...(priced && { priceCents: item.priceCents }),
          ...(item.description && { description: item.description }),
          ...(item.category && { categoryId: await categoryId(item.category) }),
          ...(item.options.length > 0 && { options: item.options }),
        };
        if (Object.keys(set).length) await tx.update(mi).set(set).where(and(eq(mi.id, matchId), eq(mi.orgId, orgId)));
        result.updated++;
        continue;
      }
      const k = itemKey(item.name, item.category);
      if (keys.has(k)) {
        result.kept++;
        continue;
      }
      keys.add(k);
      fresh.push({
        orgId,
        name: item.name,
        description: item.description,
        priceCents: item.priceCents,
        categoryId: await categoryId(item.category),
        options: item.options,
        active: item.active,
      });
    }
    if (fresh.length) await tx.insert(mi).values(fresh);
    result.added = fresh.length;
  });
  return result;
}
