import { requireAdmin } from "@/lib/admin-auth";
import { appUrl, orderAlertEmails, storeCurrency } from "@/server/config";
import { AdminNav } from "../nav";
import { ActionForm } from "../ui";
import { inputClass } from "../input-class";
import { whatsappEnabled } from "@/server/whatsapp";
import { connectPrintfulWebhookAction, registerWhatsAppAction, testAlertsAction } from "../actions";

export const metadata = { title: "Setup", robots: { index: false } };

/** Every outside account the store relies on, with what it does and where to manage it. Links and notes only, never keys. */
const SERVICES: { name: string; what: string; href: string; note?: string }[] = [
  { name: "Cloudflare", what: "Hosts the store (Worker attiregeeks-store), its database (D1) and the settings/secrets. DNS moves here from GoDaddy at launch.", href: "https://dash.cloudflare.com/", note: "Workers & Pages → attiregeeks-store → Settings → Variables and secrets" },
  { name: "Stripe", what: "Takes card, Apple Pay and Google Pay payments, refunds, payouts. Sends paid orders to the store by webhook.", href: "https://dashboard.stripe.com/", note: "Developers → Webhooks for the store's webhook" },
  { name: "Printful", what: "Makes and ships the clothing. Stores: Worldwide (Shopify-linked, ID 12159042), Canada, and the Manual/API store for new orders.", href: "https://www.printful.com/dashboard", note: "Settings → Stores; Developers → API tokens" },
  { name: "Resend", what: "Sends order receipts, shipping emails and hand-ship (shilajit) alerts. Also holds the newsletter list (Contacts) and sends newsletters (Broadcasts), free up to 1,000 contacts.", href: "https://resend.com/emails" },
  { name: "Tawk.to", what: "Free live chat bubble on the store. Answer chats in the dashboard or the tawk.to phone app.", href: "https://dashboard.tawk.to/", note: "Administration → Chat Widget has the property and widget IDs" },
  { name: "Google Cloud", what: "The OAuth client behind \"Continue with Google\" on customer log-in.", href: "https://console.cloud.google.com/auth/clients", note: "Google Auth Platform → Clients; redirect URI is <store address>/api/auth/google/callback" },
  { name: "Google Analytics", what: "Visitor and sales tracking. IDs are set in Admin › Theme › Tracking codes.", href: "https://analytics.google.com/" },
  { name: "Google Ads", what: "Ad conversion tracking (AW-17501535170).", href: "https://ads.google.com/" },
  { name: "Meta (Facebook/Instagram)", what: "Meta pixel 2000468010712008 for ads, plus the shop's Facebook and Instagram pages.", href: "https://business.facebook.com/events_manager2" },
  { name: "WhatsApp", what: "\"Talk to a person\" in the Ayra chat (and the green button when AI_CHAT=0) opens WhatsApp +1 778 909 9555.", href: "https://business.whatsapp.com/" },
  { name: "GitHub", what: "The store's code (arsh981/attiregeeks, folder store). Changes merged to main deploy automatically.", href: "https://github.com/arsh981/attiregeeks" },
  { name: "GoDaddy", what: "Where attiregeeks.com is registered and its DNS lives today. Point DNS to Cloudflare at launch.", href: "https://dcc.godaddy.com/control/portfolio" },
  { name: "Shopify", what: "The old store. Keep until launch: product photos and the hero videos still load from Shopify's CDN. Cancel after they're copied.", href: "https://admin.shopify.com/" },
];

export default async function AdminSetup() {
  await requireAdmin();
  const checks: [string, boolean, string][] = [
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
        <h2 className="font-semibold">Test order alerts</h2>
        <p className="mt-1 text-sm text-neutral-600">Sends one test message by WhatsApp and email. WhatsApp only arrives if you messaged the store&apos;s WhatsApp number in the last 24 hours.</p>
        <ActionForm action={testAlertsAction} submit="Send test alert" pendingText="Sending…" className="mt-4" />
        <details className="mt-4 text-sm">
          <summary className="cursor-pointer text-neutral-600">WhatsApp says &quot;Account not registered&quot;?</summary>
          <ActionForm action={registerWhatsAppAction} submit="Register WhatsApp number" pendingText="Registering…" className="mt-3 space-y-3">
            <input name="pin" inputMode="numeric" maxLength={6} placeholder="Choose a 6-digit PIN" className={inputClass} />
          </ActionForm>
        </details>
      </section>
      <section className="mt-6 rounded-2xl bg-neutral-50 p-5">
        <h2 className="font-semibold">Printful shipping updates</h2>
        <p className="mt-1 text-sm text-neutral-600">Press once after the Printful settings are in, so Printful tells the store when orders ship.</p>
        <ActionForm action={connectPrintfulWebhookAction} submit="Connect Printful updates" className="mt-4" />
      </section>
      <section className="mt-6 rounded-2xl bg-neutral-50 p-5">
        <h2 className="font-semibold">Accounts &amp; services</h2>
        <p className="mt-1 text-sm text-neutral-600">Everything the store uses, and where to log in. Keys and passwords are never shown here.</p>
        <ul className="mt-3 divide-y divide-black/5">
          {SERVICES.map((s) => (
            <li key={s.name} className="py-3 text-sm">
              <a href={s.href} target="_blank" rel="noreferrer" className="font-semibold underline">
                {s.name} ↗
              </a>
              <p className="text-neutral-700">{s.what}</p>
              {s.note && <p className="text-xs text-neutral-500">{s.note}</p>}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
