# AttireGeeks store

The new attiregeeks.com: a custom shop that replaces Shopify. Products and prices
live in our own database, customers pay with Stripe, clothing orders go straight
to Printful, and shilajit orders come to the team to ship by hand.

| Area | What it does |
| --- | --- |
| Storefront | Home, collections (`/collections/<type or tag>`), product pages with colour/size picker and reviews, cart, private order-status page. Same `/products/<handle>` addresses as Shopify, and old `/policies/…` links redirect. |
| Currencies | Prices are stored in CAD. Stripe's Adaptive Pricing shows and charges each customer in their own currency at checkout (150+ countries). |
| Shipping | The cart asks for the country (and state/province for US, CA, AU). Apparel gets Printful's live rates; hand-shipped items add a flat rate per country (`MANUAL_SHIPPING_RATES`). Customers pick the speed on the Stripe page. |
| Checkout | Stripe Checkout. Prices are always re-read from the database. No tax is collected yet (sales are under the registration thresholds); Stripe Tax can be added later. |
| Printful | When a payment succeeds, the Printful items are sent to Printful's API and submitted for production. Printful's webhook (plus a daily check) brings back tracking, and the customer gets a "shipped" email. If Printful refuses an order, the team gets an email and can fix it and press **Send to Printful again**. |
| After the order | The order page, the "thank you" and "shipped" emails and the note on Printful's packing slip share their wording in `src/lib/after-order.ts`. Delivery times come from `src/lib/delivery.ts`. |
| Shilajit (hand-shipped) | The team gets an email with the address, and the order appears under **Admin → Orders → To ship by hand**. Enter the carrier and tracking number, press **Mark shipped**, and the customer is emailed. |
| Admin (`/admin`) | Orders, product import, show/hide and delete (also removes it from Printful), Judge.me review import, content pages, and a setup checklist. Protected by `ADMIN_PASSWORD`. |
| WellnessGeeks | Every product has a brand. Requests to `wellness.<domain>` show only wellness products. Until that site launches (`WELLNESS_SITE_LIVE=1`), the main store keeps selling shilajit too. |

## Stack

Next.js 16 on **Cloudflare Workers** (via OpenNext) · **Cloudflare D1** database (SQLite) with Drizzle ORM · Stripe · Printful API · Resend (email) · Tailwind CSS 4 · Vitest (tests run against a real local D1).

Everything runs in one Cloudflare account: the site, the database and the daily job. No separate database company.

## Run it locally

```bash
npm install
cp .dev.vars.example .dev.vars     # set ADMIN_PASSWORD; keys are optional
npm run db:migrate                 # local D1 database
npm run db:seed                    # three demo products
npm run dev                        # http://localhost:3000 (admin: /admin)
npm test
```

`npm run preview` builds the real Cloudflare Worker and runs it locally on http://localhost:8787.

## Going live (one-time setup)

Costs: Cloudflare **Workers Paid, $5/month** (the free plan's 10 ms CPU limit is too small for a Next.js site). D1 and the cron are included. Stripe and Printful charge per order as before. Resend is free up to 3,000 emails/month.

1. **Cloudflare database.** In the Cloudflare dashboard open **Storage & Databases → D1 → Create**, name it `attiregeeks-store`, and put its Database ID into `wrangler.jsonc` (`d1_databases[0].database_id`).
2. **Cloudflare site.** **Workers & Pages → Create → Import a repository**, pick `arsh981/attiregeeks`, set the **root directory** to `store`, build command `npx opennextjs-cloudflare build`, deploy command `npm run deploy` (it applies database migrations, then deploys). Every push to `main` then redeploys automatically. You get a `…workers.dev` address to test on before the domain moves.
3. **Printful.** In Printful: **Stores → Connect via API** to create a "Manual order / API" store for the new site. Then at developers.printful.com create a **private token** for your account (not one store) with access to orders, store products (read), shipping rates and webhooks.
   - `PRINTFUL_API_TOKEN` = the token
   - `PRINTFUL_STORE_ID` = the new API store's id (new orders go here)
   - `PRINTFUL_IMPORT_STORE_ID` = the Shopify store's id in Printful (used only to copy the products across)
   - `PRINTFUL_WEBHOOK_SECRET` = any long random text
4. **Stripe.** `STRIPE_SECRET_KEY` from Developers → API keys. Add a webhook endpoint `https://<site>/api/stripe/webhook` for `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired` and `charge.refunded`, and put its signing secret in `STRIPE_WEBHOOK_SECRET`. Turn on **Settings → Adaptive Pricing**.
5. **Email.** Create a Resend account, verify the attiregeeks.com domain, then set `RESEND_API_KEY`, `EMAIL_FROM_ADDRESS` (e.g. `orders@attiregeeks.com`) and `ORDER_ALERT_EMAILS` (who gets "ship this shilajit order" emails).
6. **Other secrets:** `ADMIN_PASSWORD` and `CRON_SECRET` (any long random text). Set every secret in **Workers → attiregeeks-store → Settings → Variables and secrets**. While testing on the workers.dev address, change the `APP_URL` variable to that address.
7. **Fill the store** from `/admin`: **Products → Import products** (copies all products, prices, descriptions and photos from Shopify and links them to Printful), **Reviews → Import** the Judge.me CSV, **Pages** (paste About, FAQ and policies), then **Setup → Connect Printful updates**.
8. **Test order.** Use Stripe test keys and set `PRINTFUL_CONFIRM_ORDERS=0` so Printful keeps orders as drafts (nothing is printed or charged). Check the order appears in Printful and in the admin, then switch to live keys and remove `PRINTFUL_CONFIRM_ORDERS`.

9. **Live chat (free, optional).** Sign up at tawk.to, add the site, then open **Administration → Chat Widget**. The widget code contains `embed.tawk.to/<property id>/<widget id>`: set `TAWK_PROPERTY_ID` and `TAWK_WIDGET_ID` as variables. The chat bubble then shows above the WhatsApp button. Answer chats in the tawk.to dashboard or its phone app.
10. **Email marketing (free up to 1,000 contacts).** Sign-ups from the footer box are saved in **/admin/subscribers** (with a CSV download for Mailchimp or Klaviyo) and, once `RESEND_API_KEY` is set, copied to **Resend → Audience → Contacts**. Send newsletters from **Resend → Broadcasts**; Resend adds the unsubscribe link. Optional: create a segment in Resend and set `RESEND_SEGMENT_ID` to put new sign-ups in it.
    **New visitor offer.** A bar pops up after 5 seconds and emails new visitors their own code (10% off a first order, one code per address, works once). Turn it off or change the percent in **/admin/theme → New visitor offer**. Past 60 offer emails a day the code is shown on screen instead, so order emails keep their share of Resend's allowance.
    **Your own discount codes.** Create them in **/admin/discounts** (percent off, with an optional last day, number of uses and minimum spend), turn them off, and see how often they were used. `https://attiregeeks.com/?discount=CODE` adds a code to the shopper's cart.
    **WhatsApp Channel offers (free).** Paste the channel's link in **/admin/theme → WhatsApp Channel** to show "Get offers on WhatsApp" in the footer, on the thank-you page and in order emails. In **/admin/discounts**, **Share on WhatsApp** next to a code writes the post to copy into the channel (WhatsApp has no way to post to a channel from a website).

### Reviews

Judge.me reviews come in with **Reviews → Import**. After an order ships, the shipping email links the customer to their order page, where they can review each product in it once. Those reviews are marked "Verified buyer" and wait in **/admin/reviews** until approved; the team gets an email (`ORDER_ALERT_EMAILS`) for each one.

### Before cancelling Shopify (step 4)

- Product photos imported in step 7, and the logos in `src/lib/storefront.ts`, still point at Shopify's image servers. They have to be copied to Cloudflare first (planned for the switchover step).
- Move attiregeeks.com's DNS from GoDaddy to Cloudflare and attach the domain to the Worker, then set `APP_URL=https://attiregeeks.com` and update the Stripe webhook address.

## Settings reference

| Name | Where | Meaning |
| --- | --- | --- |
| `APP_URL` | var | Public address, used in emails and webhooks |
| `STORE_CURRENCY` | var | Currency prices are stored in (`cad`) |
| `SHOPIFY_STORE_URL` | var | Pre-fills the import form |
| `MANUAL_SHIPPING_RATES` | var | Flat shipping for hand-shipped items, in cents per country, `*` = everywhere else |
| `WELLNESS_SITE_LIVE` | var | `1` keeps shilajit off the main store (only wellness.* hosts show it). Set to `1` on Arsh's request, Dec 2026 |
| `WELLNESS_HOSTS` | var | Extra hosts that should show the wellness site (e.g. a preview address) |
| `PRINTFUL_CONFIRM_ORDERS` | var | `0` keeps Printful orders as drafts (testing) |
| `STRIPE_ADAPTIVE_PRICING` | var | `0` turns off local currencies at checkout |
| `GA_MEASUREMENT_ID` / `GOOGLE_ADS_ID` / `META_PIXEL_ID` | var | Tracking tags. They default to the IDs the Shopify store uses (G-1V0C74P3Y6, AW-17501535170, Meta pixel 2000468010712008); set one to `off` to remove it. The Meta pixel also gets product views, add to cart, checkout started (`src/lib/meta-pixel.ts`) and paid orders |
| `HERO_VIDEO_URL` / `HERO_VIDEO_MOBILE_URL` | var | The homepage video (16:9 and 9:16). They default to the current videos on the Shopify CDN; copy them to Cloudflare before cancelling Shopify |
| `LOGO_URL`, `WELLNESS_LOGO_URL` | var | Override the header logos (a logo uploaded in Admin → Theme wins) |
| `ANNOUNCEMENT_TEXT` | var | Text in the thin bar above the header |
| `WHATSAPP_NUMBER` | var | Number for the floating "Chat with us" button; empty hides it |
| `TAWK_PROPERTY_ID`, `TAWK_WIDGET_ID` | var | Tawk.to live chat widget; empty hides it |
| `RESEND_SEGMENT_ID` | var | Optional Resend segment that new subscribers are added to |
| `AI_CHAT` | var | `0` turns off the AI chat assistant and brings back the WhatsApp button (and Tawk.to if set) |
| `AI_DAILY_NEURONS` | var | Daily Workers AI budget, default 9000 (Cloudflare's free allowance is 10,000 a day) |
| `BRIEFING_EMAILS` | var | Who gets the morning briefing and urgent alerts (comma separated). Empty = `ORDER_ALERT_EMAILS` |
| `DESIGN_BOT` | var | `0` turns off the daily design bot |
| `DESIGN_BOT_EMAILS` | var | Who gets the daily design preview. Empty = `BRIEFING_EMAILS` |
| `DESIGN_BOT_COLORS` | var | Garment colours for new designs, comma separated (default Black, White, Navy, Maroon and a cream, as Printful names them) |
| `DESIGN_BOT_TEE_PRODUCT`, `DESIGN_BOT_HOODIE_PRODUCT` | var | Printful catalog products used as blanks (default 71 Bella+Canvas 3001 and 380 Cotton Heritage M2580) |
| `DESIGN_BOT_HOUR_UTC` | var | Hour (UTC) the day's designs start, default 17 (9 AM Vancouver in winter) |
| `DESIGN_BOT_BATCH` | var | Designs made per 20-minute run, default 15 |
| `OWNER_TIME_ZONE` | var | Time zone for dates in the briefing, default `America/Vancouver` |
| `OWNER_AI_SUMMARY` | var | `0` drops the short AI summary at the top of the briefing |
| `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ALERTS_TO` | var | WhatsApp alerts: the sending number's ID from Meta, and the number that receives them (digits, e.g. 1778…) |
| `WHATSAPP_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN` | secret | WhatsApp alerts, see "Owner briefing and alerts" |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | var / secret | "Continue with Google" on customer log-in. Google Cloud OAuth client (Web application) with redirect URI `<store address>/api/auth/google/callback`. Without them only email + password shows. |
| `ADMIN_PASSWORD`, `CRON_SECRET`, `STRIPE_*`, `PRINTFUL_*`, `RESEND_API_KEY`, `EMAIL_FROM_ADDRESS`, `ORDER_ALERT_EMAILS` | secret | See the steps above |

## Owner briefing and alerts

Plain automations that watch the store for you (no AI service to pay for):

- **Morning briefing** at 16:00 UTC (8 AM Vancouver in winter): sales in the last 24 hours, hand-shipped orders waiting (late after 24h), Printful orders on hold or failed or slow, and Stripe disputes that need an answer. A two-sentence summary at the top comes from Cloudflare Workers AI's free daily allowance (one small request a day); if it's unavailable the briefing goes out without it.
- **Urgent alerts** every hour: a Printful problem, a late hand-shipped order or a new dispute, each sent once.

Both go by email (`BRIEFING_EMAILS`, needs Resend set up) and, if set up, WhatsApp. Routes: `/api/cron/briefing`, `/api/cron/alerts` (cron in `custom-worker.ts`).

**WhatsApp stays free.** Meta only lets a business send a normal message within 24 hours of your last message to it, and the first 1,000 of those a month are free; outside that window it would need a paid template. So the store only sends on WhatsApp if you've messaged the sending number in the last 23.5 hours, and otherwise sends email only. Reply anything (e.g. "ok") to the briefing each day to keep WhatsApp coming.

WhatsApp setup (about 10 minutes, free):

1. On [developers.facebook.com](https://developers.facebook.com) create an app with the WhatsApp use case. Under **WhatsApp → API Setup**, Meta gives you a free test number to send from.
2. In the **To** list there, add the phone that should receive alerts and confirm the code WhatsApp sends it.
3. In Cloudflare (Workers → attiregeeks-store → Settings → Variables and secrets) add: `WHATSAPP_PHONE_NUMBER_ID` (shown on API Setup), `WHATSAPP_ALERTS_TO` (the receiving number, digits only with country code), and as secrets `WHATSAPP_TOKEN` (a permanent token: Business settings → System users → add one → Generate token with `whatsapp_business_messaging`), `WHATSAPP_APP_SECRET` (App settings → Basic → App secret) and `WHATSAPP_VERIFY_TOKEN` (any random text you make up).
4. Under **WhatsApp → Configuration → Webhook**, set the callback URL to `<APP_URL>/api/whatsapp/webhook`, the verify token to the same random text, and subscribe to **messages**.
5. From the receiving phone, send "hi" to the test number. Alerts start with the next briefing or alert.

## Shop assistant (AI chat)

The "Chat with us" bubble is our own assistant, running on Cloudflare Workers AI (Llama 3.1 8B) inside the free daily allowance. It answers from the product list, the Shipping, Refund, FAQ and Contact information pages in `/admin/pages`, and an order's status once the shopper gives the order number **and** the email used at checkout. It never promises refunds, discounts or dates; on the wellness site it makes no health claims. "Talk to a person" opens WhatsApp (`WHATSAPP_NUMBER`) or the contact page.

Every AI call is counted per UTC day in `ai_usage` and stops before `AI_DAILY_NEURONS` (one answer is roughly 15-25 neurons, so about 400 answers a day). After that, or if AI is unavailable, it answers common questions (shipping, returns, sizing, order status) with links until the next day, so it never costs money. Code: `src/server/ai.ts`, `src/server/support-chat.ts`, `src/components/support-chat.tsx`, `/api/chat`.

## Adding new products later

1. In Printful, open the **Manual order / API** store (the one in `PRINTFUL_STORE_ID`), click **Add product**, design it and set retail prices in CAD.
2. In `/admin/products`, press **Sync from Printful**. New products appear on the shop; running it again updates colours, sizes, prices and mockups but keeps the category, brand and show/hide you set in the admin.

## Daily design bot

Every day after 17:00 UTC the bot makes the day's typography designs (50 by default, set on `/admin/designs`), spread evenly over the categories (Motivational, Faith, Love, Gym, Funny) and alternating tees and hoodies, in batches of 15 every 20 minutes. Each takes the next unused headline from the curated library in `src/lib/design/phrases/` (only ever add to the end of a list: ids come from positions; faith phrases stay neutral for every religion), is laid out with one of six layouts in `src/lib/design/layouts.ts`, rendered as a 150 dpi PNG with resvg inside the Worker (`/_internal/design-render` in `custom-worker.ts`, fonts and logo in `public/media/design/`), created in Printful with the shop's neck label, added to the shop **hidden** and tagged with its collection, and given Printful mockups. Once the day's batch is ready the owner gets one email (each design with Approve / Skip when there are 10 or fewer, otherwise a digest with Approve all). Approve shows the product; Skip deletes it from Printful and the shop. The email buttons open `/designs/review`, which only acts when the button there is pressed. Drafts are also in `/admin/designs`, with Approve all (per category too), the designs-a-day setting and "Make the next batch now". Prices copy what the shop already charges for the same blank and size. Preview layouts locally: `npx tsx scripts/design-samples.ts out-dir all 6`.

## Look

The storefront look is "Soft Stone": warm stone backgrounds, dark brown-black text, rounded shapes, Marcellus titles and Figtree text, with clothes hanging on a wardrobe rail at the top of the homepage. Colours and button styles live in `src/app/globals.css`. **Admin → Theme → Logo and favicon** replaces the header and email logo and the browser tab icon. **Admin → Theme → Clothes on the rail** picks the garments, colours and order. **Admin → Theme → Store look** switches the shop and the customer emails between Soft Stone and the original dark look; the dark one is the `[data-look="night"]` part of the same file, and the email colours are in `src/server/email-layout.ts`.

## How orders flow

1. Cart → `startCheckout` re-prices every line from D1, gets shipping options, saves a pending order and opens Stripe Checkout.
2. Stripe webhook `checkout.session.completed` → `markOrderPaid` (one atomic D1 batch, safe to receive twice) creates a fulfilment per kind (`printful`, `manual`).
3. Printful part → `POST /orders?confirm=true` with external id `AG-<order number>`, the Printful catalog variant and the print files. Retrying never duplicates: it first looks the order up by that id.
4. Printful webhook → re-reads the order from Printful's API (the webhook payload isn't trusted), saves tracking, emails the customer once. A daily cron (15:00 UTC) does the same for anything missed.
5. Manual part → email to `ORDER_ALERT_EMAILS`, then **Mark shipped** in the admin emails the customer.

## Customer accounts

Shoppers can create an account at `/account` with email + password or Google. Passwords are stored as PBKDF2-SHA256 hashes (100,000 rounds, random salt); five wrong tries lock the account for 15 minutes. Password reset and email confirmation links are sent with Resend, work once, and expire (60 minutes / 48 hours). The account page shows orders placed while logged in, plus older orders with the same email once the email is confirmed (Google emails count as confirmed), and past shipping addresses. Logged-in checkouts use a Stripe customer, so Stripe fills in the email and remembers the address.
