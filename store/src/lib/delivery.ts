import { countries } from "./regions";

/**
 * How long an order takes, in business days. The shipping times are the ones on /pages/shipping-policy
 * and the FAQ; the making time is Printful's own. Change those pages and these numbers together.
 */
export const MAKE_DAYS = [2, 5] as const;
const SHIP_DAYS = { near: [5, 10], far: [10, 20] } as const;

export const isNear = (country: string) => country === "CA" || country === "US";

export function shipDays(country: string) {
  return isNear(country) ? SHIP_DAYS.near : SHIP_DAYS.far;
}

/** Holidays on the same date every year, when neither the printer nor the post works. */
const HOLIDAYS = ["01-01", "12-25", "12-26"];

/** The date that is n business days after a day ("2026-12-25"). */
export function addBusinessDays(day: string, n: number) {
  const d = new Date(`${day}T12:00:00Z`);
  while (n > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (d.getUTCDay() % 6 !== 0 && !HOLIDAYS.includes(d.toISOString().slice(5, 10))) n--;
  }
  return d;
}

/** When an order placed now should arrive, e.g. { place: "Canada", from: "Jan 7", to: "Jan 19" }. */
export function deliveryEstimate(country: string | null | undefined, now = new Date()) {
  // Cloudflare sends XX or T1 when it doesn't know the country; the shop is in Canada.
  const found = countries().find((c) => c.code === country?.toUpperCase()) ?? countries().find((c) => c.code === "CA")!;
  const today = now.toLocaleDateString("en-CA", { timeZone: "America/Vancouver" });
  const [min, max] = shipDays(found.code);
  const show = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const place = ["US", "GB", "NL", "PH", "AE"].includes(found.code) ? `the ${found.name}` : found.name;
  return { code: found.code, place, from: show(addBusinessDays(today, MAKE_DAYS[0] + min)), to: show(addBusinessDays(today, MAKE_DAYS[1] + max)) };
}
export type DeliveryEstimate = ReturnType<typeof deliveryEstimate>;
