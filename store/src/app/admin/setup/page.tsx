import { requireAdmin } from "@/lib/admin-auth";
import { appUrl, storeCurrency } from "@/server/config";
import { setupChecks } from "./checks";
import { Badge, Card, PageHeader } from "../_ui/kit";
import { Icon } from "../_ui/icons";
import { ActionForm } from "../ui";
import { inputClass } from "../input-class";
import { connectPrintfulWebhookAction, registerWhatsAppAction, testAlertsAction } from "../actions";

export const metadata = { title: "Setup", robots: { index: false } };

/** Every outside account the store relies on, with what it does and where to manage it. Links and notes only, never keys. */
const SERVICES: { name: string; what: string; href: string; note?: string }[] = [
  { name: "Cloudflare", what: "Hosts the store (Worker attiregeeks-store), its database (D1), uploads (R2), DNS, email forwarding and the settings/secrets.", href: "https://dash.cloudflare.com/", note: "Workers & Pages → attiregeeks-store → Settings → Variables and secrets" },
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
  { name: "GoDaddy", what: "Where attiregeeks.com is registered. Its nameservers point to Cloudflare, so DNS is managed in Cloudflare.", href: "https://dcc.godaddy.com/control/portfolio" },
];

export default async function AdminSetup() {
  await requireAdmin();
  const checks = setupChecks();
  const done = checks.filter((c) => c[1]).length;
  return (
    <>
      <PageHeader
        title="Setup"
        description={<>Store address: {appUrl()} · Prices in {storeCurrency().toUpperCase()}. Settings live in Cloudflare → Workers → attiregeeks-store → Settings → Variables and secrets.</>}
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Settings check" description={`${done} of ${checks.length} in place`} actions={<Badge tone={done === checks.length ? "green" : "amber"}>{Math.round((done / checks.length) * 100)}%</Badge>}>
          <div className="mb-4 h-2 overflow-hidden rounded-full bg-neutral-100">
            <div className="h-full rounded-full bg-emerald-500" style={{ width: `${(done / checks.length) * 100}%` }} />
          </div>
          <ul className="divide-y divide-black/[0.06]">
            {checks.map(([label, ok, key]) => (
              <li key={label} className="flex items-start gap-3 py-2.5 text-sm">
                <span className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full ${ok ? "bg-emerald-50 text-emerald-600" : "bg-amber-50 text-amber-700"}`}>
                  <Icon name={ok ? "check" : "alert"} className="size-3" />
                </span>
                <span className="min-w-0 flex-1">
                  {label}
                  {!ok && <code className="mt-0.5 block break-words text-xs text-neutral-500">{key}</code>}
                </span>
              </li>
            ))}
          </ul>
        </Card>
        <div className="space-y-6">
          <Card title="Test order alerts" description="Sends one test message by WhatsApp and email. WhatsApp only arrives if you messaged the store's WhatsApp number in the last 24 hours.">
            <ActionForm action={testAlertsAction} submit="Send test alert" pendingText="Sending…" />
            <details className="mt-4 text-sm">
              <summary className="cursor-pointer text-neutral-600">WhatsApp says &quot;Account not registered&quot;?</summary>
              <ActionForm action={registerWhatsAppAction} submit="Register WhatsApp number" pendingText="Registering…" className="mt-3 space-y-3">
                <input name="pin" inputMode="numeric" maxLength={6} placeholder="Choose a 6-digit PIN" className={inputClass} />
              </ActionForm>
            </details>
          </Card>
          <Card title="Printful shipping updates" description="Press once after the Printful settings are in, so Printful tells the store when orders ship.">
            <ActionForm action={connectPrintfulWebhookAction} submit="Connect Printful updates" />
          </Card>
        </div>
      </div>
      <Card title="Accounts & services" description="Everything the store uses, and where to log in. Keys and passwords are never shown here." className="mt-6">
        <ul className="grid gap-3 sm:grid-cols-2">
          {SERVICES.map((s) => (
            <li key={s.name} className="rounded-xl border border-black/[0.06] p-4 text-sm">
              <a href={s.href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold hover:underline">
                {s.name} <Icon name="external" className="size-3.5" />
              </a>
              <p className="mt-1 text-neutral-700">{s.what}</p>
              {s.note && <p className="mt-1 text-xs text-neutral-500">{s.note}</p>}
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
