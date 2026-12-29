import "server-only";
import { and, eq, gt, gte, isNotNull, lt, or, sql, notExists, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import type { AutomationConfig } from "@/db/schema";
import { renderTemplate } from "@/lib/loyalty";
import { reachableBy, sendMessage } from "./messaging";
import { applyPoints } from "./customers";
import { sendDueMonthlyReports } from "./monthly-report";
import { sendAllPending } from "./offers";
import { orgHasAccess } from "./platform";
import { sendReviewRequest, DEFAULT_REVIEW_MESSAGE, REVIEW_COOLDOWN_DAYS } from "./reviews";

export type AutomationType = "win_back" | "birthday" | "review_request";

export const AUTOMATION_DEFAULTS: Record<AutomationType, { title: string; blurb: string; config: AutomationConfig }> = {
  win_back: {
    title: "Win-back",
    blurb: "Message customers who haven't visited in a while, with bonus points to bring them back.",
    config: {
      inactiveDays: 30,
      bonusPoints: 200,
      subject: "We miss you at {business}",
      message: "Hi {name}, it's been a while! We added {points} bonus points to your account. See you soon at {business}.",
    },
  },
  birthday: {
    title: "Birthday",
    blurb: "Send a birthday treat on the customer's birthday.",
    config: {
      bonusPoints: 500,
      subject: "Happy birthday from {business}!",
      message: "Happy birthday {name}! Here are {points} bonus points from all of us at {business}.",
    },
  },
  review_request: {
    title: "Review requests",
    blurb: "Ask for a review a few hours after a completed order.",
    config: { delayHours: 2, message: DEFAULT_REVIEW_MESSAGE },
  },
};

const c = schema.customers;

/**
 * The daily run only looks back this far (longer than a day, so a missed run is caught up).
 * Turning an automation on must not message everyone who ever lapsed or ordered; "Run now" does.
 */
const DAILY_WINBACK_DAYS = 7;
const DAILY_REVIEW_DAYS = 2;

async function getAutomation(orgId: string, type: AutomationType) {
  const [a] = await db
    .select()
    .from(schema.automations)
    .where(and(eq(schema.automations.orgId, orgId), eq(schema.automations.type, type)));
  return a;
}

async function messageWithBonus(args: {
  org: typeof schema.organizations.$inferSelect;
  customer: typeof schema.customers.$inferSelect;
  type: "win_back" | "birthday";
  config: AutomationConfig;
  dedupeKey: string;
}) {
  const { org, customer, config } = args;
  // No points for a message that can't go out (e.g. phone only while texting isn't set up).
  const channel = reachableBy(customer, "email");
  if (!channel) return false;
  const vars = { name: customer.name?.split(" ")[0] ?? "there", business: org.name, points: config.bonusPoints ?? 0 };
  const sent = await sendMessage({
    orgId: org.id,
    customerId: customer.id,
    channel,
    to: (channel === "email" ? customer.email : customer.phone)!,
    subject: channel === "email" ? renderTemplate(config.subject ?? "", vars) : null,
    body: renderTemplate(config.message ?? "", vars),
    automationType: args.type,
    dedupeKey: args.dedupeKey,
  });
  if (sent && config.bonusPoints) {
    await db.transaction((tx) =>
      applyPoints(tx, {
        orgId: org.id,
        customerId: customer.id,
        points: config.bonusPoints!,
        type: "bonus",
        note: args.type === "birthday" ? "Birthday bonus" : "Win-back bonus",
      }),
    );
  }
  return sent;
}

export async function runWinBack(org: typeof schema.organizations.$inferSelect, config: AutomationConfig, daily = false, now = new Date()) {
  const days = config.inactiveDays ?? 30;
  const cutoff = new Date(now.getTime() - days * 86400_000);
  const oldest = daily ? gte(c.lastVisitAt, new Date(cutoff.getTime() - DAILY_WINBACK_DAYS * 86400_000)) : undefined;
  const targets = await db
    .select()
    .from(c)
    .where(and(eq(c.orgId, org.id), eq(c.marketingOptIn, true), isNotNull(c.lastVisitAt), lt(c.lastVisitAt, cutoff), oldest));
  let sent = 0;
  for (const customer of targets) {
    // One win-back per lapse: a new visit resets the key.
    const key = `winback:${customer.id}:${customer.lastVisitAt!.toISOString().slice(0, 10)}`;
    if (await messageWithBonus({ org, customer, type: "win_back", config, dedupeKey: key })) sent++;
  }
  return sent;
}

export async function runBirthday(org: typeof schema.organizations.$inferSelect, config: AutomationConfig, now = new Date()) {
  const month = now.getUTCMonth() + 1;
  const day = now.getUTCDate();
  const targets = await db
    .select()
    .from(c)
    .where(
      and(
        eq(c.orgId, org.id),
        eq(c.marketingOptIn, true),
        sql`extract(month from ${c.birthday}) = ${month}`,
        sql`extract(day from ${c.birthday}) = ${day}`,
      ),
    );
  let sent = 0;
  for (const customer of targets) {
    const key = `birthday:${now.getUTCFullYear()}:${customer.id}`;
    if (await messageWithBonus({ org, customer, type: "birthday", config, dedupeKey: key })) sent++;
  }
  return sent;
}

export async function runReviewRequests(org: typeof schema.organizations.$inferSelect, config: AutomationConfig, daily = false, now = new Date()) {
  const delay = (config.delayHours ?? 2) * 3600_000;
  const latest = new Date(now.getTime() - delay);
  const earliest = new Date(latest.getTime() - (daily ? DAILY_REVIEW_DAYS : 7) * 86400_000);
  const due = await db
    .select({ order: schema.orders, customer: c })
    .from(schema.orders)
    .innerJoin(c, eq(c.id, schema.orders.customerId))
    .where(
      and(
        eq(schema.orders.orgId, org.id),
        inArray(schema.orders.status, ["completed", "ready"]),
        lt(schema.orders.createdAt, latest),
        gte(schema.orders.createdAt, earliest),
        eq(c.marketingOptIn, true),
        notExists(
          db
            .select({ one: sql`1` })
            .from(schema.reviewRequests)
            .where(
              or(
                eq(schema.reviewRequests.orderId, schema.orders.id),
                and(
                  eq(schema.reviewRequests.customerId, schema.orders.customerId),
                  gt(schema.reviewRequests.createdAt, sql`now() - make_interval(days => ${REVIEW_COOLDOWN_DAYS})`),
                ),
              ),
            ),
        ),
      ),
    );
  let sent = 0;
  const asked = new Set<string>();
  for (const { order, customer } of due) {
    // One ask per customer, however many orders they made.
    if (asked.has(customer.id) || !reachableBy(customer, "sms")) continue;
    asked.add(customer.id);
    if (
      await sendReviewRequest({
        orgId: org.id,
        customerId: order.customerId!,
        locationId: order.locationId,
        orderId: order.id,
        template: config.message,
      })
    )
      sent++;
  }
  return sent;
}

export async function runAutomation(orgId: string, type: AutomationType, opts: { force?: boolean; daily?: boolean } = {}) {
  const [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, orgId));
  const a = await getAutomation(orgId, type);
  if (!org || org.deletedAt || !a) return 0;
  if (!a.enabled && !opts.force) return 0;
  const config = { ...AUTOMATION_DEFAULTS[type].config, ...a.config };
  const n =
    type === "win_back"
      ? await runWinBack(org, config, opts.daily)
      : type === "birthday"
        ? await runBirthday(org, config)
        : await runReviewRequests(org, config, opts.daily);
  await db.update(schema.automations).set({ lastRunAt: new Date() }).where(eq(schema.automations.id, a.id));
  return n;
}

/** Called by the daily scheduler for every business. One business failing never stops the rest. */
export async function runAllAutomations() {
  const enabled = await db.select().from(schema.automations).where(eq(schema.automations.enabled, true));
  const results: { orgId: string; type: AutomationType; sent: number }[] = [];
  for (const a of enabled) {
    try {
      if (!(await orgHasAccess(a.orgId))) continue;
      results.push({ orgId: a.orgId, type: a.type, sent: await runAutomation(a.orgId, a.type, { daily: true }) });
    } catch (e) {
      console.error(`[automations] ${a.type} failed for ${a.orgId}`, e);
    }
  }
  await sendAllPending().catch((e) => console.error("[offers] daily send failed", e));
  await sendDueMonthlyReports().catch((e) => console.error("[monthly report] daily send failed", e));
  return results;
}

export async function ensureAutomations(orgId: string) {
  await db
    .insert(schema.automations)
    .values(
      (Object.keys(AUTOMATION_DEFAULTS) as AutomationType[]).map((type) => ({
        orgId,
        type,
        enabled: false,
        config: AUTOMATION_DEFAULTS[type].config,
      })),
    )
    .onConflictDoNothing();
}
