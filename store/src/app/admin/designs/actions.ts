"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin-auth";
import { approveAllWaiting, collectStyleSamples, decideDraft, designBotEnabled, draftsByIds, makeNextBatch, PER_DAY_CHOICES, redoPhotos, retryFailedDrafts, runDesignBot, saveBotSettings, setDesignPrices, setDraftPrice, setMockupView, startStyleSamples } from "@/server/design-bot";
import type { ActionState } from "../actions";

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function decideDesignAction(form: FormData) {
  await requireAdmin();
  const { id, op } = z.object({ id: z.string(), op: z.enum(["approve", "skip"]) }).parse({ id: form.get("id"), op: form.get("op") });
  const [d] = await draftsByIds([id]);
  if (d) await decideDraft(d, op);
  revalidatePath("/", "layout");
}

/** Approve every waiting draft, or every waiting draft in one category. */
export async function approveAllAction(_: ActionState, form: FormData): Promise<ActionState> {
  await requireAdmin();
  const cat = String(form.get("category") ?? "") || undefined;
  try {
    const n = await approveAllWaiting(cat);
    revalidatePath("/", "layout");
    return { ok: n ? `${n} designs are now live in the shop.` : "Nothing was waiting." };
  } catch (e) {
    return { error: msg(e) };
  }
}

/** Makes the next batch of drafts straight away (they count towards today's total). */
export async function makeDesignsNowAction(_: ActionState): Promise<ActionState> {
  await requireAdmin();
  if (!designBotEnabled()) return { error: "The design bot is off (DESIGN_BOT=0) or Printful isn't connected." };
  try {
    const made = await makeNextBatch();
    revalidatePath("/admin", "layout");
    if (made.failed.length) return { error: `Made ${made.made}. Problems: ${made.failed.slice(0, 5).join(" | ")}` };
    return { ok: made.made ? `Made ${made.made} new drafts. Mockups follow within about 20 minutes.` : "Nothing new to make." };
  } catch (e) {
    return { error: msg(e) };
  }
}

/** Clears failed drafts and makes them again (one batch now; the rest follow on the next runs today). */
export async function retryFailedAction(_: ActionState): Promise<ActionState> {
  await requireAdmin();
  if (!designBotEnabled()) return { error: "The design bot is off (DESIGN_BOT=0) or Printful isn't connected." };
  try {
    const r = await retryFailedDrafts();
    revalidatePath("/admin", "layout");
    if (!r.cleared) return { ok: "No failed designs to retry." };
    if (r.failed.length) return { error: `Cleared ${r.cleared} failed. Made ${r.made}. Still failing: ${r.failed.slice(0, 3).join(" | ")}` };
    return { ok: `Cleared ${r.cleared} failed designs and made ${r.made} again. The rest follow every 20 minutes today.` };
  } catch (e) {
    return { error: msg(e) };
  }
}

/** Deletes the designs still waiting (Printful too) and makes them again with the current layout and placement. */
export async function remakeWaitingAction(_: ActionState, form?: FormData): Promise<ActionState> {
  await requireAdmin();
  if (!designBotEnabled()) return { error: "The design bot is off (DESIGN_BOT=0) or Printful isn't connected." };
  try {
    const garment = form?.get("garment") === "hoodie" ? "hoodie" : form?.get("garment") === "tee" ? "tee" : undefined;
    const r = await retryFailedDrafts(new Date(), undefined, ["draft", "ready", "emailed", "failed"], garment);
    revalidatePath("/admin", "layout");
    if (!r.cleared) return { ok: "Nothing was waiting." };
    if (r.failed.length) return { error: `Removed ${r.cleared}. Made ${r.made} again. Problems: ${r.failed.slice(0, 3).join(" | ")}` };
    return { ok: `Removed ${r.cleared} waiting designs and made ${r.made} again. The rest follow with the next daily run.` };
  } catch (e) {
    return { error: msg(e) };
  }
}

const toCents = (v: FormDataEntryValue | null) => {
  const n = Number(String(v ?? "").replace(/[^0-9.]/g, ""));
  return n > 0 && n < 1000 ? Math.round(n * 100) : undefined;
};

/** One design's selling price (cheapest size; bigger sizes keep their extra). */
export async function setDesignPriceAction(form: FormData) {
  await requireAdmin();
  const cents = toCents(form.get("price"));
  const [d] = await draftsByIds([String(form.get("id"))]);
  if (d && cents) await setDraftPrice(d, cents);
  revalidatePath("/", "layout");
}

/** Default tee and hoodie prices for new designs, applied to the ones waiting too. */
export async function setDesignPricesAction(_: ActionState, form: FormData): Promise<ActionState> {
  await requireAdmin();
  const teePrice = toCents(form.get("teePrice"));
  const hoodiePrice = toCents(form.get("hoodiePrice"));
  if (!teePrice && !hoodiePrice) return { error: "Enter a tee or hoodie price." };
  try {
    const n = await setDesignPrices({ ...(teePrice ? { teePrice } : {}), ...(hoodiePrice ? { hoodiePrice } : {}) });
    revalidatePath("/", "layout");
    return { ok: `Saved. ${n} waiting designs updated; new designs use these prices.` };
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

export async function setPerDayAction(form: FormData) {
  await requireAdmin();
  const n = Number(form.get("perDay"));
  if (PER_DAY_CHOICES.includes(n)) await saveBotSettings({ perDay: n });
  revalidatePath("/admin/designs");
}

const garmentOf = (v: FormDataEntryValue | null) => (v === "hoodie" ? "hoodie" : v === "tee" ? "tee" : undefined);

/** Photographs one recent tee and hoodie in every Printful mockup style. */
export async function startStyleSamplesAction(_: ActionState): Promise<ActionState> {
  await requireAdmin();
  if (!designBotEnabled()) return { error: "The design bot is off (DESIGN_BOT=0) or Printful isn't connected." };
  try {
    await startStyleSamples();
    revalidatePath("/admin/designs");
    return { ok: "Printful is making the samples. Press Check samples in about a minute." };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function checkStyleSamplesAction(_: ActionState): Promise<ActionState> {
  await requireAdmin();
  try {
    const pending = await collectStyleSamples();
    revalidatePath("/admin/designs");
    return pending ? { ok: "Still being made. Try again in a minute." } : { ok: "Samples are below." };
  } catch (e) {
    return { error: msg(e) };
  }
}

/** Main photo / extra gallery views for new tee or hoodie mockups. */
export async function setMockupViewAction(_: ActionState, form: FormData): Promise<ActionState> {
  await requireAdmin();
  const garment = garmentOf(form.get("garment"));
  const op = z.enum(["main", "add", "remove", "reset"]).safeParse(form.get("op"));
  if (!garment || !op.success) return { error: "Unknown choice." };
  try {
    await setMockupView(garment, op.data, { group: String(form.get("group") ?? ""), option: String(form.get("option") ?? "") || undefined });
    revalidatePath("/admin/designs");
    return { ok: "Saved. New designs use it; press Redo photos to update the ones you have." };
  } catch (e) {
    return { error: msg(e) };
  }
}

/** Re-photographs waiting and live designs in the chosen style (old photos stay until the new ones are in). */
export async function redoPhotosAction(_: ActionState, form: FormData): Promise<ActionState> {
  await requireAdmin();
  try {
    const n = await redoPhotos(garmentOf(form.get("garment")));
    revalidatePath("/admin/designs");
    return { ok: `${n} designs queued. About 24 get new photos every hour.` };
  } catch (e) {
    return { error: msg(e) };
  }
}

/** Pauses or resumes new designs (photos of existing designs keep going). */
export async function setPausedAction(form: FormData) {
  await requireAdmin();
  await saveBotSettings({ paused: form.get("paused") === "1", pauseAppliedAt: new Date().toISOString() });
  revalidatePath("/admin/designs");
}
