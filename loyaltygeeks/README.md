# LoyaltyGeeks

All-in-one platform for local businesses and franchises: online ordering, loyalty points, CRM, AI review replies and marketing automations.

## What's in this first version

| Area | What it does |
| --- | --- |
| Online ordering | Pickup and delivery ordering page per location (`/s/<business>/<location>`) with item choices (sizes, extras) and opening hours (the menu stays readable while closed), live order board for staff, order status page for customers. |
| Ordering page look | The customer pages use the business's own colors (from Dashboard > Wallet cards) and its logo: one uploaded on Dashboard > Menu, or else the wallet card's. |
| Delivery drivers | `/dashboard/delivery`: each location connects its own Uber Direct and/or DoorDash Drive account (owners, or the manager of that one location; accounts are never shared between locations), or uses its own driver. The cheapest (or chosen) courier is booked when staff press Start preparing; driver status is polled while an order page is open, so there are no webhooks to set up. Needs Stripe card payments. Keys are encrypted with `COURIER_KEY_SECRET`, or `DATABASE_URL` when that isn't set (changing either means entering courier keys again). Skip has no public courier API. |
| Payments | Each location connects its own Stripe account on `/dashboard/payments` (Connect, direct charges), so stores with different owners are paid directly. Customers pay by card at checkout or at pickup; cancelling a paid order refunds it. Optional platform fee. |
| Email & SMS | Resend for email, Twilio for texts. Every message is logged with its delivery status; unsubscribe link (plus one-click header) on emails, STOP on texts, and unsubscribed people are never messaged again. |
| Loyalty | Points per $1, rewards at a threshold, earned and redeemed online **and** in store, shared across every location. Full points ledger; cancelling an order reverses points. |
| CRM | One contact per person per business (matched by phone or email), tags, birthdays, opt-in, visit and spend history, rule-based segments. |
| Reviews | Review requests by SMS/email, a feedback page that always offers the public Google link, AI-drafted replies in the brand voice (Claude), template fallback without an API key. |
| Automations | Win-back (lapsed customers + bonus points), birthday treats, review requests after orders. Opt-in only, deduped so nobody gets the same message twice. |
| Optional features | Dashboard > Features: offers, AI offer ideas, refer a friend, double points days, challenges, stamp card, VIP membership, birthday discount, nearby reminders and the monthly report email. All off until the owner turns them on. |
| Sign-up links per store | Dashboard > Locations has a link and QR code for each store (`/s/<business>/join?store=<store>`). It only records where a member joined; the card and points work everywhere. `/s/<business>/join` keeps working for the whole business. |
| Daily sales | `/dashboard/sales`: sales per store and by type for one day, 7 days, 14 days, 1 month or custom dates (up to 366 days). Owners and managers; one-store logins only get their own store. Days follow each store's time zone. Includes Clover sales without a customer, which the monthly report doesn't. |
| Monthly report | `/dashboard/rewards-fund`: new members and sales per store, plus the rewards fund for brands with different store owners: each store pays in for points it gives and gets back what its redeemed rewards cost. Owners settle outside the app. Can be emailed on the 1st to owners and managers (Dashboard > Features, off by default); one-store logins only get their own store. |
| Multi-location / franchise | Many locations per business, franchise flag, per-location Google link and order pause, staff roles (owner / manager / staff) and logins limited to one location. |

## Stack

Next.js 16 (App Router, server actions) · TypeScript · Tailwind CSS 4 · PostgreSQL + Drizzle ORM · Anthropic SDK (Claude Opus 5.5) · Vitest.

## Run it locally

```bash
cp .env.example .env          # set DATABASE_URL (Postgres 14+)
npm install
npm run db:migrate   # applies every migration not yet run, whatever its date
npm run db:seed               # demo café: owner@demo.test / demo1234, franchisee kits@demo.test / demo1234
npm run dev                   # http://localhost:3000
```

Demo ordering page: http://localhost:3000/s/sunny-side-cafe (set `BASE_PATH=/loyalty` to try the production path locally)

AI review replies: set `ANTHROPIC_API_KEY` in `.env` (or run `ant auth login`). Without it, replies come from a template.

### Email, texts and payments

Fill in the matching block of `.env.example`:

- **Email:** `RESEND_API_KEY` and an `EMAIL_FROM_ADDRESS` on a domain verified in Resend.
- **Plan limit warnings:** admins in `PLATFORM_ADMIN_EMAILS` get an email at 85% of the Resend and Neon free plans. Database running time and traffic also need `NEON_API_KEY` (secret) and `NEON_PROJECT_ID`. After an upgrade set `RESEND_MONTHLY_LIMIT`, `NEON_STORAGE_LIMIT_GB`, `NEON_COMPUTE_LIMIT_HOURS` and `NEON_EGRESS_LIMIT_GB` to the new plan.
- **Texts:** `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and a `TWILIO_MESSAGING_SERVICE_SID` (or `TWILIO_FROM_NUMBER`). Point the number's incoming-message webhook at `https://<your-app>/api/twilio/inbound` so STOP replies mark customers unsubscribed. US numbers need A2P 10DLC registration (or a toll-free number) before carriers deliver marketing texts.
- **Payments:** `STRIPE_SECRET_KEY` for the LoyaltyGeeks platform account (with Connect enabled), and a Connect webhook ("events on connected accounts") to `https://<your-app>/api/stripe/webhook` for `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed` and `checkout.session.expired`; put its signing secret in `STRIPE_WEBHOOK_SECRET`. Each location then clicks **Connect Stripe** on Card payments.
- **Plan billing (LoyaltyGeeks subscriptions):** uses the same `STRIPE_SECRET_KEY` (the AttireGeeks Stripe account). Prices are created in Stripe automatically the first time someone picks a plan (lookup keys `lg_starter_monthly_cad`, `lg_growth_monthly_cad`, `lg_pro_monthly_cad`, Canadian dollars, per location). Add a normal (not Connect) webhook to `https://hub.attiregeeks.com/loyalty/api/stripe/billing` for `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted` and `invoice.payment_failed`, and put its signing secret in `STRIPE_BILLING_WEBHOOK_SECRET`. Turn on the Customer portal in Stripe (Settings > Billing > Customer portal) so owners can change cards and cancel. Owners pick a plan under **Plan & billing**; access follows the subscription (active, trialing or past due = on). The same webhook emails `PLATFORM_ADMIN_EMAILS` when a LoyaltyGeeks or SignageGeeks payment fails or subscription ends.
- **SignageGeeks checkout:** the SignageGeeks dashboard posts to `/api/signage/checkout` (plan, number, login email) to open a Stripe page with those filled in. Prices are in `src/lib/signage-plans.ts`.

Without these keys the app still runs: messages wait in the outbox as "queued" and orders are pay-at-pickup.

Automations run when something calls `POST /api/cron/automations` with `Authorization: Bearer $CRON_SECRET`, or from **Run now** on the Automations page.

## Deploy (Cloudflare Workers, at hub.attiregeeks.com/loyalty)

The app runs as its own Cloudflare Worker named `loyaltygeeks` (built with OpenNext). The hub Worker at `hub.attiregeeks.com` forwards `/loyalty/*` to it. The database stays on Neon Postgres.

1. Cloudflare dashboard > **Workers & Pages** > **Create** > **Import a repository**. Pick this repo and set:
   - **Root directory**: `loyaltygeeks`
   - **Build command**: `npx opennextjs-cloudflare build` (its `npm run build` runs `scripts/migrate.mjs` first, so code never goes live before its database changes)
   - **Deploy command**: `npx opennextjs-cloudflare deploy`
   - **Build variables**: `DATABASE_URL` (required for migrations; without it the build skips them) and `BASE_PATH=/loyalty`, `ALLOWED_ORIGINS=hub.attiregeeks.com` (read at build time).
2. Worker **Settings > Variables and Secrets** (type *Secret*): `DATABASE_URL`, and any keys from `.env.example` you use. `CRON_SECRET` is not needed (don't add it later: customer card links would change). Plain settings (`BASE_PATH`, `APP_URL`, `ALLOWED_ORIGINS`, `HUB_URL`) are in `wrangler.jsonc`.
3. The daily automations run from the cron trigger in `wrangler.jsonc` (17:00 UTC), which calls `/api/cron/automations` inside the Worker with a key derived from `DATABASE_URL` (or `CRON_SECRET` if set). The daily run only messages people who became due in the last few days; **Run now** covers everyone.
4. In the hub Worker (repo `arsh981/signage`, `cloudflare/worker.js`), point the `/loyalty` proxy at this Worker's `*.workers.dev` address.
5. Webhook URLs: `https://hub.attiregeeks.com/loyalty/api/stripe/webhook` and `https://hub.attiregeeks.com/loyalty/api/twilio/inbound`.

Try the Cloudflare build locally with `npm run cf:preview` (put local secrets in `.dev.vars`).

Locked out? `/forgot` emails a reset link (needs email set up). Without email, a platform admin can set an `ADMIN_RECOVERY_CODE` secret (16+ characters), use it once at `/recover`, then delete it.

### Vercel (previous host)

`vercel.json` still works for Vercel until the move is complete.

The app runs as its own Vercel project, and the hub project at `hub.attiregeeks.com` forwards `/loyalty` to it (Next.js multi-zones).

1. Import this GitHub repo in Vercel as a new project and set **Root Directory** to `loyaltygeeks`.
2. Add a Postgres database from the project's **Storage** tab (e.g. Neon) so `DATABASE_URL` is set. Use the pooled connection string.
3. Environment variables:
   - `BASE_PATH` = `/loyalty`
   - `APP_URL` = `https://hub.attiregeeks.com/loyalty`
   - `ALLOWED_ORIGINS` = `hub.attiregeeks.com`
   - `CRON_SECRET` = a long random string
   - plus the email, text and Stripe keys from `.env.example` when you have them.
4. Deploy. `vercel-build` runs database migrations, then builds. `vercel.json` runs automations daily at 17:00 UTC (Vercel's free plan allows daily crons; on Pro, change it to hourly).
5. In the **hub** project's `vercel.json` (or `next.config` rewrites), forward the path to this project:

   ```json
   {
     "rewrites": [
       { "source": "/loyalty", "destination": "https://<this-project>.vercel.app/loyalty" },
       { "source": "/loyalty/:path*", "destination": "https://<this-project>.vercel.app/loyalty/:path*" }
     ]
   }
   ```

   Signage can be added the same way at `/signage`.
6. Webhook URLs then become `https://hub.attiregeeks.com/loyalty/api/stripe/webhook` and `https://hub.attiregeeks.com/loyalty/api/twilio/inbound`.

## Clover POS (automatic points)

Dashboard > POS integrations links each location to its Clover merchant account. Sales rung up on
Clover with a customer attached earn points automatically (pre-tax, tips excluded, tier bonus
applied); refunds take points back. Repeat webhooks are safe.

Platform setup, once: create an app in the Clover developer dashboard (sandbox first) with
Read customers, Read orders, Read payments, Read merchant, Read inventory and Write orders. Site URL:
`https://hub.attiregeeks.com/loyalty/api/clover/callback`. Webhook URL:
`https://hub.attiregeeks.com/loyalty/api/clover/webhook` with Orders and Payments ticked (the
verification code shows in the Worker logs). Worker secrets: `CLOVER_APP_ID`,
`CLOVER_APP_SECRET`, `CLOVER_WEBHOOK_AUTH_CODE`, and `CLOVER_ENV=sandbox` while testing
(`CLOVER_REGION` = na/eu/la, default na).

Online orders can go to Clover too: POS integrations > "Send online orders to Clover", per location,
off by default (`src/server/clover-orders.ts`). Each order is created on the location's Clover and sent
to its order printer. Orders paid online are sent with $0 prices, pay at pickup orders with the full
amount. Webhooks for these orders are ignored, so points and sales count once. Merchants who installed
before Write orders was added must uninstall and reinstall the app.

## Menu import

Dashboard > Menu > Import menu copies a menu in from a connected Clover location, or from a CSV
exported from another app (Square, Shopify and Toast layouts are recognised; other columns can be
matched by hand). Items with no set price come in hidden. The Clover app needs the Read inventory
permission; merchants who installed before it was added must uninstall and reinstall the app.

## Backups

The database is backed up every night (encrypted, last 14 days kept) by the GitHub Actions workflow
`Database backup`, and can be put back to any of those days from Actions > `Database restore`.
Setup and restore steps: [docs/backups.md](docs/backups.md).

## Tests

```bash
createdb loyaltygeeks_test     # once
npm test                       # unit + database tests (uses TEST_DATABASE_URL or loyaltygeeks_test)
```

## Not built yet

- Tips, Apple Pay / Google Pay buttons on the menu page (Stripe Checkout already offers wallets), and paying for in-store sales.
- Per-business sending domains and phone numbers (all businesses share the platform's sender for now).
- **Google reviews import / posting.** Reviews are pasted in; replies are copied back to Google by hand.
- **POS integrations.** Counter sales are entered on the Orders & POS page.
- Per-location time zones, per-location menus and prices, delivery, customer self-serve rewards page, billing for your own customers.

## Layout

```
src/db/schema.ts        database tables
src/lib/loyalty.ts      pricing + points rules (pure, unit tested)
src/server/*            orders, customers, segments, reviews, AI, automations, messaging
src/app/dashboard/*     owner/staff dashboard
src/app/s/*             customer ordering pages
src/app/r/[token]       review request landing page
tests/                  Vitest tests
```
