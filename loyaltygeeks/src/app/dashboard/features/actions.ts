"use server";

import { and, count, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireAuth } from "@/lib/auth";
import { back, cents, errMsg, int, str } from "@/lib/forms";
import { FEATURE_DEFAULTS, isFeatureKey, parseCoordinates, type FeatureConfigs, type FeatureKey } from "@/lib/features";
import { formatMoney } from "@/lib/loyalty";
import { getFeatures, saveFeatureConfig, setFeatureEnabled } from "@/server/features";
import { refreshAppleCardsForOrg, updateGoogleClass } from "@/server/wallet";
import { FEATURE_INFO } from "./info";

const PAGE = "/dashboard/features";

/** Saved wallet cards show the features, so ask them to update. Never blocks saving. */
async function refreshCards(orgId: string, key: FeatureKey) {
  if (key === "monthly_report") return; // not on the card
  await Promise.all([
    refreshAppleCardsForOrg(orgId).catch((e) => console.error("[wallet] Apple refresh failed", e)),
    key === "nearby" && updateGoogleClass(orgId).catch((e) => console.error("[wallet] Google refresh failed", e)),
  ]);
}

const at = (key: string) => `${PAGE}?open=${key}`;

export async function toggleFeature(fd: FormData) {
  const auth = await requireAuth("owner");
  const key = str(fd, "key");
  const on = str(fd, "on") === "1";
  if (!isFeatureKey(key)) back(PAGE, "Unknown feature", "error");
  let hint = "";
  try {
    const features = await getFeatures(auth.org.id);
    if (key === "ai_offers" && on && !features.offers.enabled) throw new Error("Turn on Offers first. AI ideas are for writing offers");
    if (key === "nearby" && on && !Object.keys(features.nearby.config.places).length) throw new Error("Add where your store is first, then turn this on");
    await setFeatureEnabled(auth.org.id, key, on);
    if (key === "offers" && !on) await setFeatureEnabled(auth.org.id, "ai_offers", false);
    if (key === "challenges" && on) {
      const C = schema.challenges;
      const [n] = await db.select({ n: count() }).from(C).where(and(eq(C.orgId, auth.org.id), eq(C.active, true)));
      if (!n!.n) hint = ". Now add your first challenge";
    }
    await refreshCards(auth.org.id, key);
  } catch (e) {
    back(at(key), errMsg(e), "error");
  }
  back(on ? at(key) : PAGE, `${FEATURE_INFO[key].title} is ${on ? "on" : "off"}${hint}`);
}

/** A whole number between two limits, or an error naming the field. */
function num(fd: FormData, name: string, label: string, min: number, max: number) {
  const n = int(fd, name);
  if (n == null || n < min || n > max) throw new Error(`${label} must be from ${min.toLocaleString("en-US")} to ${max.toLocaleString("en-US")}`);
  return n;
}

function money(fd: FormData, name: string, label: string) {
  const n = str(fd, name) ? cents(fd, name) : 0;
  if (n == null || n < 0 || n > 1_000_000_00) throw new Error(`Check the ${label}`);
  return n;
}

const parsers: { [K in FeatureKey]?: (fd: FormData, current: FeatureConfigs[K]) => FeatureConfigs[K] } = {
  referrals: (fd) => ({
    referrerPoints: num(fd, "referrerPoints", "Points for the customer", 0, 1_000_000),
    friendPoints: num(fd, "friendPoints", "Points for the friend", 0, 1_000_000),
    minSpendCents: money(fd, "minSpend", "smallest purchase"),
    maxPerMonth: num(fd, "maxPerMonth", "Friends per month", 1, 1000),
  }),
  double_points: (fd) => {
    const days = fd.getAll("days").map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
    if (!days.length) throw new Error("Pick at least one day");
    const startHour = num(fd, "startHour", "Start time", 0, 23);
    const endHour = num(fd, "endHour", "End time", 1, 24);
    if (endHour <= startHour) throw new Error("The end time must be after the start time");
    return { multiplier: num(fd, "multiplier", "Points multiplier", 2, 5), days, startHour, endHour };
  },
  stamps: (fd, current) => ({
    needed: num(fd, "needed", "Stamps needed", 2, 30),
    reward: str(fd, "reward").slice(0, 60) || FEATURE_DEFAULTS.stamps.reward,
    minSpendCents: money(fd, "minSpend", "smallest purchase"),
    startedAt: current.startedAt,
  }),
  vip: (fd) => ({
    name: str(fd, "name").slice(0, 30) || FEATURE_DEFAULTS.vip.name,
    priceCents: money(fd, "price", "price"),
    days: num(fd, "days", "Days", 1, 366),
    bonusPct: num(fd, "bonusPct", "Extra points %", 0, 500),
    perk: str(fd, "perk").slice(0, 100).replace(/\.$/, ""),
  }),
  birthday: (fd) => ({ percent: num(fd, "percent", "Discount %", 1, 100) }),
  nearby: (fd) => {
    const places: FeatureConfigs["nearby"]["places"] = {};
    for (const [k, v] of fd.entries()) {
      if (!k.startsWith("place:") || typeof v !== "string" || !v.trim()) continue;
      const p = parseCoordinates(v);
      if (!p) throw new Error("That place couldn't be read. Paste numbers like 49.2827, -123.1207 or press Use where I am now");
      places[k.slice("place:".length)] = p;
    }
    return { message: str(fd, "message").slice(0, 80) || FEATURE_DEFAULTS.nearby.message, places };
  },
};

export async function saveFeature(fd: FormData) {
  const auth = await requireAuth("owner");
  const key = str(fd, "key");
  if (!isFeatureKey(key) || !parsers[key]) back(PAGE, "Unknown feature", "error");
  try {
    const features = await getFeatures(auth.org.id);
    const parse = parsers[key] as (fd: FormData, current: unknown) => FeatureConfigs[FeatureKey];
    const config = parse(fd, features[key].config);
    if (key === "nearby") {
      const mine = await db.select({ id: schema.locations.id }).from(schema.locations).where(eq(schema.locations.orgId, auth.org.id));
      const places = (config as FeatureConfigs["nearby"]).places;
      for (const id of Object.keys(places)) if (!mine.some((l) => l.id === id)) delete places[id];
      if (features.nearby.enabled && !Object.keys(places).length) throw new Error("Keep at least one store location, or turn this off");
    }
    await saveFeatureConfig(auth.org.id, key, config);
    if (features[key].enabled) await refreshCards(auth.org.id, key);
  } catch (e) {
    back(at(key), errMsg(e), "error");
  }
  back(at(key), `${FEATURE_INFO[key].title} settings saved`);
}

export async function addChallenge(fd: FormData) {
  const auth = await requireAuth("owner");
  try {
    const kind = str(fd, "kind");
    if (kind !== "visits" && kind !== "spend" && kind !== "streak") throw new Error("Pick what customers have to do");
    const raw = kind === "spend" ? (cents(fd, "target") ?? 0) : num(fd, "target", kind === "visits" ? "Days" : "Weeks", 1, kind === "visits" ? 31 : 52);
    if (raw < 1 || raw > 1_000_000_00) throw new Error("Enter how much they have to spend");
    const bonusPoints = num(fd, "bonusPoints", "Bonus points", 1, 1_000_000);
    const auto = { visits: `${raw} visits this month`, spend: `Spend ${formatMoney(raw, auth.org.currency)} this month`, streak: `${raw} weeks in a row` }[kind];
    await db.insert(schema.challenges).values({ orgId: auth.org.id, kind, target: raw, bonusPoints, name: str(fd, "name").slice(0, 60) || auto });
    await refreshCards(auth.org.id, "challenges");
  } catch (e) {
    back(at("challenges"), errMsg(e), "error");
  }
  back(at("challenges"), "Challenge added");
}

export async function removeChallenge(fd: FormData) {
  const auth = await requireAuth("owner");
  await db
    .update(schema.challenges)
    .set({ active: false })
    .where(and(eq(schema.challenges.id, str(fd, "id")), eq(schema.challenges.orgId, auth.org.id)));
  await refreshCards(auth.org.id, "challenges");
  back(at("challenges"), "Challenge removed");
}
