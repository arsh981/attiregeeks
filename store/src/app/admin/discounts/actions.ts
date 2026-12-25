"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin-auth";
import { createCode, deleteCode, setCodeActive } from "@/server/discount-admin";
import type { ActionState } from "../actions";

export async function createCodeAction(_: ActionState, form: FormData): Promise<ActionState> {
  await requireAdmin();
  const get = (name: string) => String(form.get(name) ?? "");
  try {
    const row = await createCode({ code: get("code"), percent: get("percent"), minimum: get("minimum"), maxUses: get("maxUses"), lastDay: get("lastDay") });
    revalidatePath("/admin/discounts");
    return { ok: `${row.code} is ready. Shoppers can use it now.` };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "The code wasn't saved. Please try again." };
  }
}

export async function setCodeActiveAction(form: FormData) {
  await requireAdmin();
  await setCodeActive(String(form.get("code") ?? ""), form.get("active") === "1");
  revalidatePath("/admin/discounts");
}

export async function deleteCodeAction(form: FormData) {
  await requireAdmin();
  await deleteCode(String(form.get("code") ?? ""));
  revalidatePath("/admin/discounts");
}
