import { requireAdmin } from "@/lib/admin-auth";
import { appUrl, orderAlertEmails, storeCurrency } from "@/server/config";
import { AdminNav } from "../nav";
import { ActionForm } from "../ui";
import { connectPrintfulWebhookAction } from "../actions";

export const metadata = { title: "Setup", robots: { index: false } };

export default async function AdminSetup() {
  await requireAdmin();
  const checks: [string, boolean, string][] = [
    ["Stripe secret key", !!process.env.STRIPE_SECRET_KEY, "STRIPE_SECRET_KEY"],
    ["Stripe webhook secret", !!process.env.STRIPE_WEBHOOK_SECRET, "STRIPE_WEBHOOK_SECRET"],
    ["Printful API token", !!process.env.PRINTFUL_API_TOKEN, "PRINTFUL_API_TOKEN"],
    ["Printful store for new orders", !!process.env.PRINTFUL_STORE_ID, "PRINTFUL_STORE_ID (blank is fine with a store-level token)"],
    ["Printful webhook secret", !!process.env.PRINTFUL_WEBHOOK_SECRET, "PRINTFUL_WEBHOOK_SECRET"],
    ["Email sending (Resend)", !!process.env.RESEND_API_KEY && !!process.env.EMAIL_FROM_ADDRESS, "RESEND_API_KEY and EMAIL_FROM_ADDRESS"],
    ["Hand-ship order alerts", orderAlertEmails().length > 0, "ORDER_ALERT_EMAILS"],
    ["Daily Printful check", !!process.env.CRON_SECRET, "CRON_SECRET"],
  ];
  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      <AdminNav active="/admin/setup" />
      <h1 className="text-2xl font-black">Setup</h1>
      <p className="mt-1 text-sm text-neutral-600">
        Store address: {appUrl()} · Prices in {storeCurrency().toUpperCase()}. Settings live in Cloudflare → Workers → attiregeeks-store → Settings → Variables and secrets.
      </p>
      <ul className="mt-6 divide-y divide-black/5 rounded-2xl bg-neutral-50 px-5">
        {checks.map(([label, ok, key]) => (
          <li key={label} className="flex items-center justify-between py-3 text-sm">
            <span>
              {ok ? "✅" : "⚠️"} {label}
            </span>
            {!ok && <code className="text-xs text-neutral-500">{key}</code>}
          </li>
        ))}
      </ul>
      <section className="mt-6 rounded-2xl bg-neutral-50 p-5">
        <h2 className="font-semibold">Printful shipping updates</h2>
        <p className="mt-1 text-sm text-neutral-600">Press once after the Printful settings are in, so Printful tells the store when orders ship.</p>
        <ActionForm action={connectPrintfulWebhookAction} submit="Connect Printful updates" className="mt-4" />
      </section>
    </div>
  );
}
