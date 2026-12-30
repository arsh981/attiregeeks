"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { claimOffer, DiscountError } from "@/server/discounts";
import { getSite } from "@/server/site";
import { submitCustomerReview } from "@/server/reviews";
import { addSubscriber } from "@/server/subscribers";

const email = z.string().trim().toLowerCase().email().max(200);

type Result = { ok: true } | { ok: false; error: string };

/** Newsletter sign-up: saved in the store database and copied to Resend contacts. */
export async function subscribeAction(_prev: unknown, form: FormData): Promise<Result> {
  if (form.get("company")) return { ok: true };
  const parsed = email.safeParse(form.get("email"));
  if (!parsed.success) return { ok: false, error: "Please enter a valid email address." };
  const site = await getSite();
  try {
    await addSubscriber(parsed.data, site.brand);
  } catch (e) {
    console.error("Subscribe failed", e);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
  return { ok: true };
}

/** The pop-up bar: emails a first-order code. The code itself comes back only if the email couldn't be sent. */
export async function claimOfferAction(
  _prev: unknown,
  form: FormData,
): Promise<{ ok: true; emailed: true } | { ok: true; emailed: false; code: string } | { ok: false; error: string }> {
  if (form.get("company")) return { ok: true, emailed: true };
  const parsed = email.safeParse(form.get("email"));
  if (!parsed.success) return { ok: false, error: "Please enter a valid email address." };
  const site = await getSite();
  try {
    const r = await claimOffer({ email: parsed.data, brand: site.brand });
    return r.emailed ? { ok: true, emailed: true } : { ok: true, emailed: false, code: r.code };
  } catch (e) {
    if (e instanceof DiscountError) return { ok: false, error: e.message };
    console.error("New visitor offer failed", e);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

const review = z.object({
  token: z.string().min(10).max(100),
  handle: z.string().min(1).max(200),
  rating: z.coerce.number().int().min(1, "Pick a star rating.").max(5),
  title: z.string().trim().max(120).optional(),
  body: z.string().trim().min(3, "Write a few words about it.").max(4000),
  name: z.string().trim().max(60),
});

/** A buyer reviews a product from their order page. It's held for approval. */
export async function reviewAction(_prev: unknown, form: FormData): Promise<Result> {
  if (form.get("company")) return { ok: true };
  const parsed = review.safeParse({
    token: form.get("token"),
    handle: form.get("handle"),
    rating: form.get("rating") ?? 0,
    title: form.get("title") ?? undefined,
    body: form.get("body") ?? "",
    name: form.get("name") ?? "",
  });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Please check the form." };
  try {
    await submitCustomerReview(parsed.data);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Something went wrong. Please try again." };
  }
  revalidatePath(`/orders/${parsed.data.token}`);
  return { ok: true };
}
