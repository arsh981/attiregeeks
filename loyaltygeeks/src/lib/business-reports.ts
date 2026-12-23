/** Report periods and trend rules for the admin reports. No database access here. */

/** Whole days ending today. Longer periods are drawn as weeks, so every bar covers the same time. */
export const PERIODS = {
  "7d": { label: "7 days", days: 7, bucketDays: 1 },
  "30d": { label: "30 days", days: 30, bucketDays: 1 },
  "12w": { label: "12 weeks", days: 84, bucketDays: 7 },
  "52w": { label: "52 weeks", days: 364, bucketDays: 7 },
} as const;
export type PeriodKey = keyof typeof PERIODS;
export const DEFAULT_PERIOD: PeriodKey = "30d";

export function parsePeriod(v: unknown): PeriodKey {
  return typeof v === "string" && Object.hasOwn(PERIODS, v) ? (v as PeriodKey) : DEFAULT_PERIOD;
}

/** Whole-number % change, or null when there was nothing before to compare with. */
export function change(now: number, before: number): number | null {
  if (before <= 0) return null;
  return Math.round(((now - before) / before) * 100);
}

export type Trend = "growing" | "steady" | "slowing" | "quiet" | "started" | "none";

/** How a business is doing, from its orders in this period and the one before. */
export function trend(now: number, before: number): Trend {
  if (now === 0) return before === 0 ? "none" : "quiet";
  const pct = change(now, before);
  if (pct === null) return "started";
  if (pct >= 10) return "growing";
  return pct <= -10 ? "slowing" : "steady";
}

/** A round number at or above the biggest value, for the top of a chart. */
export function niceMax(max: number): number {
  if (max <= 1) return 1;
  const pow = 10 ** Math.floor(Math.log10(max));
  return [1, 2, 3, 4, 5, 6, 8, 10].map((m) => m * pow).find((n) => n >= max)!;
}
