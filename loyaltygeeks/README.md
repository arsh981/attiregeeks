# LoyaltyGeeks

All-in-one platform for local businesses and franchises: online ordering, loyalty points, CRM, AI review replies and marketing automations.

## What's in this first version

| Area | What it does |
| --- | --- |
| Online ordering | Pickup ordering page per location (`/s/<business>/<location>`), pay at pickup, live order board for staff, order status page for customers. |
| Loyalty | Points per $1, rewards at a threshold, earned and redeemed online **and** in store, shared across every location. Full points ledger; cancelling an order reverses points. |
| CRM | One contact per person per business (matched by phone or email), tags, birthdays, opt-in, visit and spend history, rule-based segments. |
| Reviews | Review requests by SMS/email, a feedback page that always offers the public Google link, AI-drafted replies in the brand voice (Claude), template fallback without an API key. |
| Automations | Win-back (lapsed customers + bonus points), birthday treats, review requests after orders. Opt-in only, deduped so nobody gets the same message twice. |
| Multi-location / franchise | Many locations per business, franchise flag, per-location Google link and order pause, staff roles (owner / manager / staff) and logins limited to one location. |

## Stack

Next.js 16 (App Router, server actions) · TypeScript · Tailwind CSS 4 · PostgreSQL + Drizzle ORM · Anthropic SDK (Claude Opus 5.5) · Vitest.

## Run it locally

```bash
cp .env.example .env          # set DATABASE_URL (Postgres 14+)
npm install
npm run db:migrate
npm run db:seed               # demo café: owner@demo.test / demo1234, franchisee kits@demo.test / demo1234
npm run dev                   # http://localhost:3000
```

Demo ordering page: http://localhost:3000/s/sunny-side-cafe

AI review replies: set `ANTHROPIC_API_KEY` in `.env` (or run `ant auth login`). Without it, replies come from a template.

Automations run when something calls `POST /api/cron/automations` with `Authorization: Bearer $CRON_SECRET` (hourly is plenty), or from **Run now** on the Automations page.

## Tests

```bash
createdb loyaltygeeks_test     # once
npm test                       # unit + database tests (uses TEST_DATABASE_URL or loyaltygeeks_test)
```

## Not built yet

- **Message delivery.** Emails and texts are written to the outbox (Messages page) but not sent until an email/SMS provider is connected.
- **Online payments.** Orders are pay-at-pickup. Card payments (e.g. Stripe) come next.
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
