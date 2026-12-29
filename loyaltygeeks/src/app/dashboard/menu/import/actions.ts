"use server";

import { assertLocationAccess, requireAuth } from "@/lib/auth";
import { errMsg } from "@/lib/forms";
import type { MenuImportPlan } from "@/lib/menu-import";
import { importMenuItems, loadCloverMenu, type MenuImportResult, type MenuImportRow } from "@/server/menu-import";

export async function getCloverMenu(locationId: string): Promise<{ ok: true; plan: MenuImportPlan } | { ok: false; error: string }> {
  const auth = await requireAuth("manager");
  try {
    assertLocationAccess(auth, locationId);
    return { ok: true, plan: await loadCloverMenu(auth.org.id, locationId) };
  } catch (e) {
    return { ok: false, error: errMsg(e) };
  }
}

export async function importMenuBatch(rows: MenuImportRow[], update: boolean): Promise<{ ok: true; result: MenuImportResult } | { ok: false }> {
  const auth = await requireAuth("manager");
  try {
    return { ok: true, result: await importMenuItems(auth.org.id, rows, { update: update === true }) };
  } catch (e) {
    console.error("[menu import]", e instanceof Error ? e.message : "failed");
    return { ok: false };
  }
}
