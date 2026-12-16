import "server-only";
import { orderAlertEmails } from "@/server/config";
import { whatsappEnabled } from "@/server/whatsapp";

/** [label, ok, what to set]. Only says whether a setting exists, never its value. */
export function setupChecks(): [string, boolean, string][] {
  return [
    ["Stripe secret key", /^(sk|rk)_/.test(process.env.STRIPE_SECRET_KEY ?? ""), process.env.STRIPE_SECRET_KEY?.startsWith("pk_") ? "STRIPE_SECRET_KEY holds the publishable key (pk_…). Use the secret key (sk_live_…) from Stripe → Developers → API keys." : "STRIPE_SECRET_KEY (starts with sk_live_)"],
    ["Stripe webhook secret", !!process.env.STRIPE_WEBHOOK_SECRET, "STRIPE_WEBHOOK_SECRET"],
    ["Printful API token", !!process.env.PRINTFUL_API_TOKEN, "PRINTFUL_API_TOKEN"],
    ["Printful store for new orders", !!process.env.PRINTFUL_STORE_ID, "PRINTFUL_STORE_ID (blank is fine with a store-level token)"],
    ["Printful webhook secret", !!process.env.PRINTFUL_WEBHOOK_SECRET, "PRINTFUL_WEBHOOK_SECRET"],
    ["Email sending (Resend)", !!process.env.RESEND_API_KEY && !!process.env.EMAIL_FROM_ADDRESS, "RESEND_API_KEY and EMAIL_FROM_ADDRESS"],
    ["Hand-ship order alerts", orderAlertEmails().length > 0, "ORDER_ALERT_EMAILS"],
    ["WhatsApp alerts", whatsappEnabled(), "WHATSAPP_TOKEN (secret), WHATSAPP_PHONE_NUMBER_ID and WHATSAPP_ALERTS_TO"],
    ["Live chat (Tawk.to)", !!process.env.TAWK_PROPERTY_ID, "TAWK_PROPERTY_ID and TAWK_WIDGET_ID (variables)"],
    ["Customer sign-in with Google", !!process.env.GOOGLE_CLIENT_ID && !!process.env.GOOGLE_CLIENT_SECRET, "GOOGLE_CLIENT_ID (variable) and GOOGLE_CLIENT_SECRET (secret)"],
    ["Daily Printful check", !!process.env.CRON_SECRET, "CRON_SECRET"],
  ];
}

/** Missing settings worth nagging about on the Overview. Optional extras (Tawk.to, WhatsApp) are left out. */
export function setupWarnings() {
  const optional = new Set(["Live chat (Tawk.to)", "WhatsApp alerts", "Printful store for new orders"]);
  return setupChecks()
    .filter(([label, ok]) => !ok && !optional.has(label))
    .map(([label]) => label);
}
