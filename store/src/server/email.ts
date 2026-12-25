import "server-only";
import { Resend } from "resend";
import type { Brand } from "@/lib/brand";
import { renderEmailHtml, type EmailContent } from "./email-layout";
import { getTheme } from "./theme";

let client: Resend | null = null;

/** content is the designed version of an email (order emails). Without it, the HTML is made from the plain text. */
export type Email = { to: string | string[]; subject: string; text: string; content?: EmailContent; replyTo?: string; brand?: Brand; unsubscribeUrl?: string };

/** Send an email with Resend. Without RESEND_API_KEY it's logged instead, so nothing breaks locally. */
export async function sendEmail(email: Email): Promise<boolean> {
  const to = Array.isArray(email.to) ? email.to : [email.to];
  if (!to.length) return false;
  if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM_ADDRESS) {
    console.info(`[email not sent: RESEND_API_KEY/EMAIL_FROM_ADDRESS unset] to=${to.join(",")} subject=${email.subject}`);
    return false;
  }
  client ??= new Resend(process.env.RESEND_API_KEY);
  const { error } = await client.emails.send({
    from: process.env.EMAIL_FROM_ADDRESS,
    to,
    subject: email.subject,
    text: email.unsubscribeUrl ? `${email.text}\n\n---\nDon't want these reminders? Unsubscribe: ${email.unsubscribeUrl}` : email.text,
    html: renderEmailHtml({ ...email, look: (await getTheme()).look.style }),
    ...(email.unsubscribeUrl ? { headers: { "List-Unsubscribe": `<${email.unsubscribeUrl}>` } } : {}),
    replyTo: email.replyTo ?? process.env.EMAIL_REPLY_TO ?? undefined,
  });
  if (error) {
    console.error("Email failed", error);
    return false;
  }
  return true;
}
