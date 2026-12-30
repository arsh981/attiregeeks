/** The optional loyalty features a business can switch on. No database access here. */
import type { SegmentRules } from "@/db/schema";

export const FEATURE_KEYS = ["offers", "ai_offers", "referrals", "double_points", "challenges", "stamps", "vip", "birthday", "nearby", "monthly_report"] as const;
export type FeatureKey = (typeof FEATURE_KEYS)[number];
export const isFeatureKey = (v: string): v is FeatureKey => (FEATURE_KEYS as readonly string[]).includes(v);

export type FeatureConfigs = {
  offers: Record<string, never>;
  ai_offers: Record<string, never>;
  referrals: { referrerPoints: number; friendPoints: number; minSpendCents: number; maxPerMonth: number };
  /** days: 0 = Sunday. Hours are 0-24 in the business time zone; endHour is not included. */
  double_points: { multiplier: number; days: number[]; startHour: number; endHour: number };
  challenges: Record<string, never>;
  /** startedAt: purchases from then on earn stamps. */
  stamps: { needed: number; reward: string; minSpendCents: number; startedAt: string | null };
  vip: { name: string; priceCents: number; days: number; bonusPct: number; perk: string };
  birthday: { percent: number };
  nearby: { message: string; places: Record<string, { lat: number; lng: number }> };
  /** The last month emailed, and the logins it went to. Kept by the daily run, not a setting. */
  monthly_report: { month: string | null; sentTo: string[] };
};

export const FEATURE_DEFAULTS: FeatureConfigs = {
  offers: {},
  ai_offers: {},
  referrals: { referrerPoints: 200, friendPoints: 200, minSpendCents: 0, maxPerMonth: 10 },
  double_points: { multiplier: 2, days: [2], startHour: 0, endHour: 24 },
  challenges: {},
  stamps: { needed: 9, reward: "Free item", minSpendCents: 0, startedAt: null },
  vip: { name: "VIP", priceCents: 999, days: 30, bonusPct: 50, perk: "" },
  birthday: { percent: 10 },
  nearby: { message: "Your rewards card is ready to scan", places: {} },
  monthly_report: { month: null, sentTo: [] },
};

export type Feature<K extends FeatureKey = FeatureKey> = { enabled: boolean; config: FeatureConfigs[K] };
export type Features = { [K in FeatureKey]: Feature<K> };

/** Saved rows (or none) into every feature with its settings filled in. */
export function resolveFeatures(rows: { key: string; enabled: boolean; config: Record<string, unknown> }[]): Features {
  return Object.fromEntries(
    FEATURE_KEYS.map((k) => {
      const row = rows.find((r) => r.key === k);
      return [k, { enabled: !!row?.enabled, config: { ...FEATURE_DEFAULTS[k], ...row?.config } }];
    }),
  ) as Features;
}

export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** "12 am", "5 pm", for hour 0-24. */
export const hourLabel = (h: number) => `${h % 12 || 12} ${h % 24 < 12 ? "am" : "pm"}`;

function localDayHour(at: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "long", hour: "numeric", hourCycle: "h23" }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { day: DAY_NAMES.indexOf(get("weekday")), hour: Number(get("hour")) };
}

/** Today's date (YYYY-MM-DD) in the business time zone. */
export const localDate = (at: Date, timeZone: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);

/** Is `today` this person's birthday? Both are YYYY-MM-DD. 29 February counts as the 28th in other years. */
export function isBirthday(birthday: string | null, today: string): boolean {
  if (!birthday) return false;
  const year = Number(today.slice(0, 4));
  const leap = new Date(Date.UTC(year, 1, 29)).getUTCMonth() === 1;
  const monthDay = birthday.slice(5, 10);
  return (monthDay === "02-29" && !leap ? "02-28" : monthDay) === today.slice(5, 10);
}

/** Points multiplier right now: the configured one inside the chosen days and hours, else 1. */
export function pointsMultiplier(f: Feature<"double_points">, at: Date, timeZone: string): number {
  if (!f.enabled) return 1;
  const { day, hour } = localDayHour(at, timeZone);
  const { multiplier, days, startHour, endHour } = f.config;
  return days.includes(day) && hour >= startHour && hour < endHour ? multiplier : 1;
}

/** "2x points on Tuesday, 2 pm to 5 pm" */
export function doublePointsText(c: FeatureConfigs["double_points"]) {
  const days = c.days.length === 7 ? "every day" : `on ${c.days.map((d) => DAY_NAMES[d]).join(", ")}`;
  const hours = c.startHour === 0 && c.endHour === 24 ? "" : `, ${hourLabel(c.startHour)} to ${hourLabel(c.endHour)}`;
  return `${c.multiplier}x points ${days}${hours}`;
}

/** One extra-points percentage covering the tier, a VIP membership and a points multiplier. */
export function combinedBonusPct(tierPct: number, vipPct: number, multiplier: number): number {
  return Math.round((100 + Math.max(0, tierPct) + Math.max(0, vipPct)) * multiplier) - 100;
}

/**
 * Weeks in a row with a purchase, ending with `current`. All dates are the Monday of a week
 * (YYYY-MM-DD).
 */
export function weekStreak(weeks: string[], current: string): number {
  const have = new Set(weeks);
  let n = 0;
  const d = new Date(`${current}T00:00:00Z`);
  while (have.has(d.toISOString().slice(0, 10))) {
    n++;
    d.setUTCDate(d.getUTCDate() - 7);
  }
  return n;
}

/** Coordinates from "49.28, -123.12" or a full Google Maps link. Null when there are none in it. */
export function parseCoordinates(raw: string): { lat: number; lng: number } | null {
  const s = raw.trim();
  const m =
    /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/.exec(s) ??
    /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(s) ??
    /[?&](?:q|query|ll)=(-?\d+(?:\.\d+)?)(?:,|%2C)\s*(-?\d+(?:\.\d+)?)/i.exec(s) ??
    /^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/.exec(s);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

/** Ready-made customer groups for offers, next to the business's own segments. */
export const AUDIENCES = {
  everyone: { label: "Everyone", rules: {} },
  lapsed: { label: "Haven't visited in 30 days", rules: { inactiveDays: 30 } },
  new: { label: "Only visited once", rules: { minVisits: 1, maxVisits: 1 } },
  regulars: { label: "Regulars (5+ visits)", rules: { minVisits: 5 } },
  recent: { label: "Visited in the last 7 days", rules: { activeWithinDays: 7 } },
} as const satisfies Record<string, { label: string; rules: SegmentRules }>;
export type AudienceKey = keyof typeof AUDIENCES;
export const isAudienceKey = (v: string): v is AudienceKey => Object.hasOwn(AUDIENCES, v);

export type OfferIdea = { audience: AudienceKey; title: string; message: string; days: number; when: string; why: string };

export function challengeGoal(c: { kind: "visits" | "spend" | "streak"; target: number }, money: (cents: number) => string): string {
  if (c.kind === "visits") return `Buy something on ${c.target} different day${c.target === 1 ? "" : "s"} this month`;
  if (c.kind === "spend") return `Spend ${money(c.target)} this month`;
  return `Buy something ${c.target} weeks in a row`;
}
