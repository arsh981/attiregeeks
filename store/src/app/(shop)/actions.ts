"use server";

import { z } from "zod";
import { sendEmail } from "@/server/email";
import { orderAlertEmails } from "@/server/config";
import { getSite } from "@/server/site";

const email = z.string().trim().toLowerCase().email().max(200);

/** Newsletter sign-up: there is no mailing-list service yet, so the team gets an email with the address. */
export async function subscribeAction(_prev: unknown, form: FormData): Promise<{ ok: true } | { ok: false; error: string }> {
  if (form.get("company")) return { ok: true };
  const parsed = email.safeParse(form.get("email"));
  if (!parsed.success) return { ok: false, error: "Please enter a valid email address." };
  const site = await getSite();
  await sendEmail({
    to: orderAlertEmails(),
    subject: `New ${site.name} subscriber`,
    text: `${parsed.data} signed up for updates on ${site.origin}.`,
  });
  return { ok: true };
}
