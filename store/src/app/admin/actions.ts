"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { passwordMatches, requireAdmin, signIn, signOut } from "@/lib/admin-auth";
import { importCatalog, parseShopifyExport } from "@/server/catalog";
import { appUrl, orderAlertEmails, ownerEmails } from "@/server/config";
import { sendEmail } from "@/server/email";
import { registerNumber, sendWhatsApp } from "@/server/whatsapp";
import { markManualShipped, refreshFromPrintful, printfulExternalId, submitToPrintful } from "@/server/orders";
import { registerPrintfulWebhook } from "@/server/printful";
import { deleteReview, importJudgeMeCsv, setReviewPublished } from "@/server/reviews";
import { removeSubscriber, syncAllToResend } from "@/server/subscribers";
import { deleteProducts } from "@/server/delete-products";
import { copyToPrintful, syncFromPrintful } from "@/server/printful-sync";

export type ActionState = { ok?: string; error?: string } | null;
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function loginAction(_: ActionState, form: FormData): Promise<ActionState> {
  if (!process.env.ADMIN_PASSWORD) return { error: "ADMIN_PASSWORD isn't set on the server yet." };
  if (!passwordMatches(String(form.get("password") ?? ""))) return { error: "Wrong password." };
  await signIn();
  redirect("/admin/home");
}

export async function logoutAction() {
  await signOut();
  redirect("/admin/login");
}

export async function markShippedAction(_: ActionState, form: FormData): Promise<ActionState> {
  await requireAdmin();
  const id = String(form.get("fulfillmentId"));
  const url = String(form.get("trackingUrl") ?? "").trim();
  if (url && !/^https?:\/\//i.test(url)) return { error: "The tracking link should start with https://" };
  try {
    await markManualShipped(id, {
      carrier: String(form.get("carrier") ?? ""),
      trackingNumber: String(form.get("trackingNumber") ?? ""),
      trackingUrl: url,
    });
  } catch (e) {
    return { error: msg(e) };
  }
  revalidatePath("/admin", "layout");
  return { ok: "Marked shipped. The customer has been emailed." };
}

export async function retryPrintfulAction(_: ActionState, form: FormData): Promise<ActionState> {
  await requireAdmin();
  const f = await submitToPrintful(String(form.get("fulfillmentId")));
  revalidatePath("/admin", "layout");
  return f?.status === "failed" ? { error: f.error ?? "Printful refused it again." } : { ok: "Sent to Printful." };
}

export async function refreshPrintfulAction(_: ActionState, form: FormData): Promise<ActionState> {
  await requireAdmin();
  try {
    await refreshFromPrintful(printfulExternalId(Number(form.get("orderNumber"))));
  } catch (e) {
    return { error: msg(e) };
  }
  revalidatePath("/admin", "layout");
  return { ok: "Updated from Printful." };
}

export async function syncPrintfulAction(): Promise<ActionState> {
  await requireAdmin();
  try {
    const s = await syncFromPrintful();
    revalidatePath("/", "layout");
    return { ok: `Added ${s.created} new and updated ${s.updated} products from Printful.${s.warnings.length ? ` Check: ${s.warnings.join("; ")}` : ""}` };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function copyToPrintfulAction(): Promise<ActionState> {
  await requireAdmin();
  try {
    const s = await copyToPrintful();
    const parts = [`Copied ${s.copied} products to Printful.`];
    if (s.left) parts.push(`${s.left} still to go: press the button again.`);
    else if (!s.failed.length) parts.push("All products are in Printful now.");
    if (s.noLabel.length) parts.push(`Copied without the inside neck label, because Printful refused it: ${s.noLabel.join("; ")}.`);
    if (s.failed.length) parts.push(`Couldn't copy: ${s.failed.join("; ")}`);
    return s.failed.length && !s.copied ? { error: parts.join(" ") } : { ok: parts.join(" ") };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function importCatalogAction(_: ActionState, form: FormData): Promise<ActionState> {
  await requireAdmin();
  const shopifyUrl = String(form.get("shopifyUrl") ?? "").trim();
  const printfulStoreId = String(form.get("printfulStoreId") ?? "").trim() || null;
  if (!/^https:\/\//.test(shopifyUrl)) return { error: "Enter the Shopify store address, e.g. https://attiregeeks.com" };
  const file = form.get("productsFile");
  try {
    const shopifyProducts = file instanceof File && file.size > 0 ? parseShopifyExport(await file.text()) : undefined;
    const s = await importCatalog({ shopifyUrl, printfulStoreId, shopifyProducts });
    revalidatePath("/", "layout");
    return {
      ok: `Imported ${s.created} new and updated ${s.updated} products (${s.printful} Printful, ${s.manual} shipped by hand, ${s.skipped} skipped).${
        s.warnings.length ? ` Check: ${s.warnings.join("; ")}` : ""
      }`,
    };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function updateProductAction(form: FormData) {
  await requireAdmin();
  const data = z
    .object({ id: z.string(), visible: z.enum(["0", "1"]), brand: z.enum(schema.BRAND_VALUES) })
    .parse({ id: form.get("id"), visible: form.get("visible"), brand: form.get("brand") });
  await db
    .update(schema.products)
    .set({ visible: data.visible === "1", brand: data.brand, updatedAt: new Date() })
    .where(eq(schema.products.id, data.id));
  revalidatePath("/", "layout");
}

/** Show or hide several products at once (ticked on the Products page). */
export async function bulkProductsAction(form: FormData) {
  await requireAdmin();
  const ids = form.getAll("ids").map(String).filter(Boolean).slice(0, 500);
  const op = z.enum(["show", "hide"]).parse(form.get("op"));
  if (!ids.length) return;
  await db
    .update(schema.products)
    .set({ visible: op === "show", updatedAt: new Date() })
    .where(inArray(schema.products.id, ids));
  revalidatePath("/", "layout");
}

/** Delete products for good, from the shop and Printful. Called by DeleteProducts after the owner confirms. */
export async function deleteProductsAction(input: string[]): Promise<ActionState> {
  await requireAdmin();
  const ids = z.array(z.string().min(1).max(64)).max(1000).parse(input);
  try {
    const r = await deleteProducts(ids);
    revalidatePath("/", "layout");
    const parts = [`Deleted ${r.deleted} product${r.deleted === 1 ? "" : "s"}.`];
    if (r.kept.length) parts.push(`Not deleted: ${r.kept.join("; ")}.`);
    if (r.left) parts.push(`${r.left} still to go: tick them and press Delete again.`);
    return r.kept.length ? { error: parts.join(" ") } : { ok: parts.join(" ") };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function importReviewsAction(_: ActionState, form: FormData): Promise<ActionState> {
  await requireAdmin();
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) return { error: "Choose the CSV file Judge.me exported." };
  try {
    const r = await importJudgeMeCsv(await file.text());
    revalidatePath("/", "layout");
    return { ok: `Imported ${r.imported} reviews (${r.skipped} skipped: duplicates, unpublished or no product).` };
  } catch (e) {
    return { error: msg(e) };
  }
}

/** Approve (show), hide or delete a review from /admin/reviews. */
export async function moderateReviewAction(form: FormData) {
  await requireAdmin();
  const id = String(form.get("id") ?? "");
  const op = String(form.get("op") ?? "");
  if (!id) return;
  if (op === "delete") await deleteReview(id);
  else await setReviewPublished(id, op === "show");
  revalidatePath("/", "layout");
}

export async function syncSubscribersAction(): Promise<ActionState> {
  await requireAdmin();
  try {
    const r = await syncAllToResend();
    revalidatePath("/admin/subscribers");
    return { ok: r.synced || r.failed ? `Copied ${r.synced} to Resend${r.failed ? `, ${r.failed} failed (try again later)` : ""}.` : "Everyone is already in Resend." };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function removeSubscriberAction(form: FormData) {
  await requireAdmin();
  const email = String(form.get("email") ?? "");
  if (email) await removeSubscriber(email);
  revalidatePath("/admin/subscribers");
}

export async function savePageAction(_: ActionState, form: FormData): Promise<ActionState> {
  await requireAdmin();
  const parsed = z
    .object({
      slug: z.string().trim().toLowerCase().regex(/^[a-z0-9-]+$/, "Use lowercase letters, numbers and dashes in the address"),
      title: z.string().trim().min(1, "Add a title"),
      body: z.string(),
      inFooter: z.boolean(),
    })
    .safeParse({ slug: form.get("slug"), title: form.get("title"), body: String(form.get("body") ?? ""), inFooter: form.get("inFooter") === "on" });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const p = parsed.data;
  await db
    .insert(schema.pages)
    .values({ ...p, updatedAt: new Date() })
    .onConflictDoUpdate({ target: schema.pages.slug, set: { title: p.title, body: p.body, inFooter: p.inFooter, updatedAt: new Date() } });
  revalidatePath("/", "layout");
  return { ok: `Saved. It's live at /pages/${p.slug}` };
}

export async function deletePageAction(form: FormData) {
  await requireAdmin();
  await db.delete(schema.pages).where(eq(schema.pages.slug, String(form.get("slug"))));
  revalidatePath("/", "layout");
}

export async function connectPrintfulWebhookAction(): Promise<ActionState> {
  await requireAdmin();
  const secret = process.env.PRINTFUL_WEBHOOK_SECRET;
  if (!secret) return { error: "Set PRINTFUL_WEBHOOK_SECRET first (any long random text)." };
  try {
    await registerPrintfulWebhook(appUrl(`/api/printful/webhook?secret=${encodeURIComponent(secret)}`));
    return { ok: "Printful will now tell the store when orders ship." };
  } catch (e) {
    return { error: msg(e) };
  }
}

/** Setup page: send one test alert by WhatsApp and email so the owner can check both arrive. */
export async function testAlertsAction(): Promise<ActionState> {
  await requireAdmin();
  const text = `Test alert from the store (${appUrl()}). If you got this, order alerts will reach you here.`;
  const whatsapp = await sendWhatsApp(`*AttireGeeks test alert*\n\n${text}`).catch(() => "failed" as const);
  const to = orderAlertEmails().length ? orderAlertEmails() : ownerEmails();
  const email = to.length ? await sendEmail({ to, subject: "AttireGeeks test alert", text }).catch(() => false) : false;
  const wa = {
    sent: "WhatsApp sent ✅",
    off: "WhatsApp is off (needs WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID and WHATSAPP_ALERTS_TO)",
    window_closed: "WhatsApp not sent: message the store's WhatsApp number first, then try again within 24 hours",
    failed: "WhatsApp failed: check the token hasn't expired (Cloudflare → Observability shows Meta's error)",
  }[whatsapp];
  const mail = email ? `email sent to ${to.join(", ")} ✅` : "email not sent (check ORDER_ALERT_EMAILS and Resend)";
  const line = `${wa}; ${mail}.`;
  return whatsapp === "sent" && email ? { ok: line } : { error: line };
}

/** Setup page: register the WhatsApp sending number (Meta error 133010). Uses the stored token server-side. */
export async function registerWhatsAppAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireAdmin();
  const pin = String(form.get("pin") ?? "").trim();
  if (!/^\d{6}$/.test(pin)) return { error: "Enter a 6-digit PIN (it becomes the number's two-step PIN)." };
  const r = await registerNumber(pin).catch((e) => ({ ok: false, detail: msg(e) }));
  return r.ok ? { ok: "WhatsApp number registered. Press Send test alert again." } : { error: `Meta said: ${r.detail}` };
}
