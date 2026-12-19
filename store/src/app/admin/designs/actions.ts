"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin-auth";
import { decideDraft, designBotEnabled, draftsByIds, makeTodaysDrafts, runDesignBot } from "@/server/design-bot";
import type { ActionState } from "../actions";

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function decideDesignAction(form: FormData) {
  await requireAdmin();
  const { id, op } = z.object({ id: z.string(), op: z.enum(["approve", "skip"]) }).parse({ id: form.get("id"), op: form.get("op") });
  const [d] = await draftsByIds([id]);
  if (d) await decideDraft(d, op);
  revalidatePath("/", "layout");
}

/** Makes today's drafts straight away (categories already done today are skipped), then checks mockups and the email. */
export async function makeDesignsNowAction(_: ActionState): Promise<ActionState> {
  await requireAdmin();
  if (!designBotEnabled()) return { error: "The design bot is off (DESIGN_BOT=0) or Printful isn't connected." };
  try {
    const made = await makeTodaysDrafts();
    await runDesignBot();
    revalidatePath("/admin", "layout");
    if (made.failed.length) return { error: `Made ${made.made}. Problems: ${made.failed.join(" | ")}` };
    return { ok: made.made ? `Made ${made.made} new drafts. Mockups take a few minutes; the email goes out when they're ready (checked every hour, or press "Check mockups now").` : "Today's drafts already exist." };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function checkDesignsAction(_: ActionState): Promise<ActionState> {
  await requireAdmin();
  try {
    const r = await runDesignBot();
    revalidatePath("/admin", "layout");
    return { ok: `Checked. ${JSON.stringify(r)}` };
  } catch (e) {
    return { error: msg(e) };
  }
}
