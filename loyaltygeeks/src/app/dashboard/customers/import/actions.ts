"use server";

import { requireAuth } from "@/lib/auth";
import { importCustomers, type ImportResult } from "@/server/customer-import";
import type { ImportRow } from "@/lib/customer-import";

export async function importCustomersBatch(rows: ImportRow[], source: string): Promise<{ ok: true; result: ImportResult } | { ok: false; error: string }> {
  const auth = await requireAuth("manager");
  try {
    return { ok: true, result: await importCustomers(auth.org.id, rows, { source, homeLocationId: auth.locationScope }) };
  } catch (e) {
    console.error("[customer import]", e instanceof Error ? e.name : "failed");
    return { ok: false, error: "This part of the list couldn't be saved." };
  }
}
