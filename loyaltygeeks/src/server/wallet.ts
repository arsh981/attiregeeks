import "server-only";
import { createHash, createHmac, createSign, timingSafeEqual } from "node:crypto";
import { after } from "next/server";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { PKPass } from "passkit-generator";
import { db, schema } from "@/db";
import { currencySymbol, nextRewardText, rewardOptions, tierFor, type RewardOption } from "@/lib/loyalty";
import { appUrl } from "@/server/messaging";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getCardExtras, getFeatures, nearbyExtras, shortDate, type CardExtras } from "@/server/features";
import { PASS_IMAGES } from "@/server/wallet-images";
import { getCardDesign, getCardImageFiles, hexToRgb, APPLE_IMAGE_NAMES, DEFAULT_DESIGN, type CardDesign } from "@/server/card-design";

/**
 * Digital loyalty cards for Apple Wallet and Google Wallet.
 *
 * Each customer gets one card per business showing their points balance. The card
 * updates by itself when points change:
 *  - Apple: the iPhone registers with our web service (/api/wallet/apple/v1/...);
 *    we send it an empty push and it downloads the new pass.
 *  - Google: we PATCH the loyalty object through the Google Wallet API.
 *
 * Both are off until their environment variables are set (see .env.example).
 */

type Customer = typeof schema.customers.$inferSelect;
type Org = typeof schema.organizations.$inferSelect;
export type CardData = { customer: Customer; org: Org; rewards: RewardOption[]; design?: CardDesign; /** Optional features that are on for this business. */ extras?: CardExtras };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s: string) => UUID.test(s);

// ---------- Signed card links ----------

function linkSecret() {
  const s = process.env.CARD_LINK_SECRET ?? process.env.UNSUBSCRIBE_SECRET ?? process.env.CRON_SECRET;
  if (s) return s;
  // Never fall back to a public constant when a real database is configured.
  if (process.env.DATABASE_URL) return createHash("sha256").update(`lg-card:${process.env.DATABASE_URL}`).digest("hex");
  return "dev-card-secret";
}

function sign(purpose: string, customerId: string, length = 32) {
  return createHmac("sha256", linkSecret()).update(`${purpose}:${customerId}`).digest("base64url").slice(0, length);
}

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function cardToken(customerId: string) {
  return sign("card", customerId);
}
export function verifyCardToken(customerId: string, token: string) {
  return isUuid(customerId) && safeEqual(cardToken(customerId), token);
}
/** Path (inside the app) of a customer's card page. */
export function cardPath(customerId: string) {
  return `/c/${customerId}?t=${cardToken(customerId)}`;
}
export function cardUrl(customerId: string) {
  return appUrl(cardPath(customerId));
}
export function appleWalletUrl(customerId: string) {
  return appUrl(`/api/wallet/apple/card/${customerId}?t=${cardToken(customerId)}`);
}
export function googleWalletUrl(customerId: string) {
  return appUrl(`/api/wallet/google/${customerId}?t=${cardToken(customerId)}`);
}

/**
 * What the card's QR code holds: the customer's page in the staff scanner. Staff scan it with
 * the scanner (or their phone camera) and land on the customer to add a purchase or redeem.
 */
export function scanUrl(customerId: string) {
  return appUrl(`/scanner/c/${customerId}`);
}

/**
 * What a barcode-style card (Code 128) holds: just the member number, short enough to scan
 * easily. The staff scanner looks the customer up by it.
 */
export function cardScanValue(data: CardData) {
  return (data.design?.barcode ?? "qr") === "code128" ? memberNumber(data.customer.id) : scanUrl(data.customer.id);
}

/** Short member number printed under the QR code. */
export function memberNumber(customerId: string) {
  return customerId.replace(/-/g, "").slice(0, 8).toUpperCase();
}

/** The customer of this business with that member number (from a barcode card, or typed). */
export async function findCustomerByMember(orgId: string, member: string): Promise<string | null> {
  if (!/^[0-9A-F]{8}$/i.test(member)) return null;
  // The member number is the first 8 hex digits of the id, i.e. the id's first block.
  const rows = await db
    .select({ id: schema.customers.id })
    .from(schema.customers)
    .where(and(eq(schema.customers.orgId, orgId), sql`left(${schema.customers.id}::text, 8) = ${member.toLowerCase()}`))
    .limit(2);
  return rows.length === 1 ? rows[0].id : null;
}

// ---------- Configuration ----------

/** Accepts a PEM as-is (with real or \n-escaped newlines) or base64 of the PEM. */
function pemFromEnv(name: string): string | null {
  const v = process.env[name]?.trim();
  if (!v) return null;
  if (v.includes("-----BEGIN")) return v.replace(/\\n/g, "\n");
  return Buffer.from(v, "base64").toString("utf8");
}

export function appleConfig() {
  const passTypeId = process.env.APPLE_PASS_TYPE_ID?.trim();
  const teamId = process.env.APPLE_TEAM_ID?.trim();
  const cert = pemFromEnv("APPLE_PASS_CERT");
  const key = pemFromEnv("APPLE_PASS_KEY");
  const wwdr = pemFromEnv("APPLE_WWDR_CERT");
  if (!passTypeId || !teamId || !cert || !key || !wwdr) return null;
  return { passTypeId, teamId, cert, key, wwdr, passphrase: process.env.APPLE_PASS_KEY_PASSPHRASE || undefined };
}

export function googleConfig() {
  const issuerId = process.env.GOOGLE_WALLET_ISSUER_ID?.trim();
  const raw = process.env.GOOGLE_WALLET_SERVICE_ACCOUNT?.trim();
  if (!issuerId || !raw) return null;
  try {
    const json = JSON.parse(raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8"));
    if (!json.client_email || !json.private_key) return null;
    return { issuerId, email: String(json.client_email), privateKey: String(json.private_key) };
  } catch {
    return null;
  }
}

export function walletStatus() {
  return { apple: !!appleConfig(), google: !!googleConfig() };
}

// ---------- Card contents (shared by both wallets) ----------

export async function getCardData(customerId: string): Promise<CardData | null> {
  if (!isUuid(customerId)) return null;
  const [row] = await db
    .select({ customer: schema.customers, org: schema.organizations })
    .from(schema.customers)
    .innerJoin(schema.organizations, eq(schema.organizations.id, schema.customers.orgId))
    .where(and(eq(schema.customers.id, customerId), isNull(schema.organizations.deletedAt)));
  if (!row) return null;
  const [design, extras, menu] = await Promise.all([
    getCardDesign(row.org.id),
    getCardExtras(row.org, row.customer),
    db
      .select()
      .from(schema.rewards)
      .where(and(eq(schema.rewards.orgId, row.org.id), eq(schema.rewards.active, true))),
  ]);
  return { ...row, rewards: rewardOptions(row.org, menu), design, extras };
}

export function cardSummary({ customer, org, rewards }: CardData) {
  const balance = customer.pointsBalance;
  const t = tierFor(customer.lifetimePoints, org.tiers);
  return {
    balance,
    name: customer.name?.trim() || "Member",
    member: memberNumber(customer.id),
    nextReward: nextRewardText(balance, rewards),
    howItWorks: `Earn ${org.pointsPerDollar} points for every ${currencySymbol(org.currency)}1. ${rewards.map((r) => `${r.cost.toLocaleString("en-US")} points = ${r.label}`).join(", ")}.`,
    tier: t.tier?.name ?? (t.next ? "Member" : null),
    tierLine: t.next
      ? `${t.toNext.toLocaleString("en-US")} pts to ${t.next.name}${t.next.bonusPct ? ` (+${t.next.bonusPct}% points)` : ""}`
      : t.tier
        ? `Top tier: +${t.tier.bonusPct}% points on every visit`
        : null,
  };
}

const offerLine = (o: { title: string; expiresAt: Date }) => `${o.title} (until ${shortDate(o.expiresAt)})`;

/** The optional features as short lines for the wallet cards, in the order they matter. */
function extraLines(data: CardData): { id: string; label: string; value: string }[] {
  const x = data.extras;
  if (!x) return [];
  return [
    ...(x.stamps
      ? [{ id: "stamps", label: "Stamp card", value: x.stamps.ready ? `${x.stamps.reward} ready!` : `${x.stamps.have} of ${x.stamps.needed} stamps to ${x.stamps.reward}` }]
      : []),
    ...(x.vip?.expiresAt ? [{ id: "vip", label: x.vip.name, value: `Until ${shortDate(x.vip.expiresAt)}${x.vip.perk ? `. ${x.vip.perk}` : ""}` }] : []),
    // Says the same thing all year: nothing updates a saved card on the day itself.
    ...(x.birthday ? [{ id: "birthday", label: "Birthday treat", value: `${x.birthday.percent}% off on your birthday. Show this card at the counter.` }] : []),
    ...(x.boost ? [{ id: "boost", label: "Extra points", value: x.boost.text }] : []),
    ...(x.challenges.length ? [{ id: "challenges", label: "Challenges", value: x.challenges.map((c) => `${c.name}: ${c.label}`).join("\n") }] : []),
  ];
}

// ---------- Apple Wallet ----------

/** Shared secret the iPhone sends back when it registers or fetches the pass (Apple needs 16+ chars). */
export function appleAuthToken(customerId: string) {
  return sign("apple", customerId, 40);
}
export function checkAppleAuth(customerId: string, header: string | null) {
  if (!isUuid(customerId) || !header?.startsWith("ApplePass ")) return false;
  return safeEqual(appleAuthToken(customerId), header.slice("ApplePass ".length).trim());
}

export function applePassJson(data: CardData, cfg: { passTypeId: string; teamId: string }) {
  const s = cardSummary(data);
  const d = data.design ?? DEFAULT_DESIGN;
  const serviceUrl = appUrl("/api/wallet/apple");
  const hasBanner = d.images.some((n) => n.startsWith("strip"));
  const x = data.extras;
  const offer = x?.offers?.[0];
  // The short versions on the front, where Apple fits four small fields at most.
  const front = [
    ...(offer ? [{ key: "offerFront", label: "OFFER", value: offer.title }] : []),
    ...(x?.stamps ? [{ key: "stampsFront", label: "STAMPS", value: x.stamps.ready ? "Free one ready" : `${x.stamps.have} / ${x.stamps.needed}` }] : []),
  ];
  const balanceField = { key: "balance", label: "POINTS", value: s.balance, changeMessage: "You now have %@ points" };
  return {
    formatVersion: 1,
    passTypeIdentifier: cfg.passTypeId,
    teamIdentifier: cfg.teamId,
    serialNumber: data.customer.id,
    organizationName: data.org.name,
    description: `${data.org.name} rewards card`,
    ...(!d.images.includes("logo.png") && { logoText: data.org.name }),
    foregroundColor: hexToRgb(d.textColor),
    labelColor: hexToRgb(d.labelColor),
    backgroundColor: hexToRgb(d.backgroundColor),
    // Apple only talks to an https web service.
    ...(serviceUrl.startsWith("https://") && { webServiceURL: serviceUrl, authenticationToken: appleAuthToken(data.customer.id) }),
    barcodes: [
      {
        format: d.barcode === "code128" ? "PKBarcodeFormatCode128" : "PKBarcodeFormatQR",
        message: cardScanValue(data),
        messageEncoding: "iso-8859-1",
        altText: `Member ${s.member}`,
      },
    ],
    // Shows the card on the lock screen near these places.
    ...(x?.nearby && { locations: x.nearby.places.map((p) => ({ latitude: p.lat, longitude: p.lng, relevantText: x.nearby!.message })) }),
    storeCard: {
      headerFields: s.tier
        ? [{ key: "tier", label: "TIER", value: s.tier, changeMessage: "You're now %@!" }]
        : [{ key: "member", label: "MEMBER", value: s.member }],
      // Apple draws primary fields on top of the banner (strip) image, where a busy picture
      // makes the number hard to read. With a banner, points move to the row below it.
      ...(hasBanner
        ? {
            primaryFields: [],
            secondaryFields: [
              balanceField,
              { key: "reward", label: "NEXT REWARD", value: s.nextReward, changeMessage: "%@" },
            ],
            auxiliaryFields: [...(front.length < 2 ? [{ key: "name", label: "NAME", value: s.name }] : []), ...front],
          }
        : {
            primaryFields: [balanceField],
            secondaryFields: [
              { key: "name", label: "NAME", value: s.name },
              { key: "reward", label: "NEXT REWARD", value: s.nextReward, changeMessage: "%@" },
            ],
            ...(front.length && { auxiliaryFields: front }),
          }),
      backFields: [
        // Always there while offers are on: iPhones only announce a change to a field the card
        // already had. Only people who agreed to offers get the announcement.
        ...(x?.offers
          ? [
              {
                key: "offer",
                label: "Latest offer",
                value: offer ? offerLine(offer) : "No offers right now",
                ...(offer && data.customer.marketingOptIn && { changeMessage: "%@" }),
              },
            ]
          : []),
        ...extraLines(data).map((l) => ({ key: l.id, label: l.label, value: l.value })),
        ...(s.tierLine ? [{ key: "tierLine", label: "Your tier", value: s.tierLine }] : []),
        { key: "how", label: "How it works", value: s.howItWorks },
        { key: "link", label: "Your card", value: cardUrl(data.customer.id) },
      ],
    },
  };
}

export async function buildApplePass(data: CardData): Promise<Buffer> {
  const cfg = appleConfig();
  if (!cfg) throw new Error("Apple Wallet isn't set up yet");
  const files: Record<string, Buffer> = { "pass.json": Buffer.from(JSON.stringify(applePassJson(data, cfg))) };
  for (const [name, b64] of Object.entries(PASS_IMAGES)) files[name] = Buffer.from(b64, "base64");
  // The business's own logo, icon and banner replace the defaults.
  if (data.design?.images.length) {
    Object.assign(files, await getCardImageFiles(data.org.id, APPLE_IMAGE_NAMES));
  }
  const pass = new PKPass(files, {
    wwdr: cfg.wwdr,
    signerCert: cfg.cert,
    signerKey: cfg.key,
    signerKeyPassphrase: cfg.passphrase,
  });
  return pass.getAsBuffer();
}

/** Device registered a pass for updates. Returns 201 (new) or 200 (already registered). */
export async function registerAppleDevice(deviceLibraryId: string, customerId: string, pushToken: string) {
  const [existing] = await db
    .select({ id: schema.appleWalletRegistrations.id })
    .from(schema.appleWalletRegistrations)
    .where(and(eq(schema.appleWalletRegistrations.deviceLibraryId, deviceLibraryId), eq(schema.appleWalletRegistrations.customerId, customerId)));
  if (existing) {
    await db.update(schema.appleWalletRegistrations).set({ pushToken }).where(eq(schema.appleWalletRegistrations.id, existing.id));
    return 200;
  }
  await db.insert(schema.appleWalletRegistrations).values({ deviceLibraryId, customerId, pushToken }).onConflictDoNothing();
  return 201;
}

export async function unregisterAppleDevice(deviceLibraryId: string, customerId: string) {
  await db
    .delete(schema.appleWalletRegistrations)
    .where(and(eq(schema.appleWalletRegistrations.deviceLibraryId, deviceLibraryId), eq(schema.appleWalletRegistrations.customerId, customerId)));
}

/** Serial numbers (customer ids) on this device that changed after `since` (ms tag we handed out). */
export async function updatedApplePasses(deviceLibraryId: string, since: string | null) {
  const changedMs = sql<string>`floor(extract(epoch from ${schema.customers.walletUpdatedAt}) * 1000)::bigint::text`;
  const sinceMs = since && /^\d+$/.test(since) ? since : null;
  const rows = await db
    .select({ id: schema.customers.id, changed: changedMs })
    .from(schema.appleWalletRegistrations)
    .innerJoin(schema.customers, eq(schema.customers.id, schema.appleWalletRegistrations.customerId))
    .where(
      and(
        eq(schema.appleWalletRegistrations.deviceLibraryId, deviceLibraryId),
        sinceMs ? sql`floor(extract(epoch from ${schema.customers.walletUpdatedAt}) * 1000) > ${sinceMs}::bigint` : undefined,
      ),
    );
  if (!rows.length) return null;
  const lastUpdated = rows.reduce((m, r) => (BigInt(r.changed) > BigInt(m) ? r.changed : m), "0");
  return { serialNumbers: rows.map((r) => r.id), lastUpdated };
}

type Fetcher = { fetch: typeof fetch };

/**
 * On Cloudflare, Apple pushes go through an mTLS certificate binding (APNS_CERT) holding a
 * Pass Type ID certificate, because Workers can't open Node's http2 client connections.
 */
function apnsBinding(): Fetcher | null {
  try {
    const { env } = getCloudflareContext();
    const b = (env as unknown as Record<string, unknown>).APNS_CERT as Fetcher | undefined;
    return b && typeof b.fetch === "function" ? b : null;
  } catch {
    return null;
  }
}

/** 410 = the device removed the pass or the token is no longer valid. */
async function handleApnsStatus(regId: string, status: number, detail = "") {
  if (status === 410) {
    await db.delete(schema.appleWalletRegistrations).where(eq(schema.appleWalletRegistrations.id, regId)).catch(() => {});
  } else if (status !== 200) {
    console.error(`[wallet] APNs push failed with ${status} ${detail}`.trim());
  }
}

/** Ask every iPhone holding this customer's pass to download it again. */
async function pushApple(customerId: string) {
  const regs = await db
    .select()
    .from(schema.appleWalletRegistrations)
    .where(eq(schema.appleWalletRegistrations.customerId, customerId));
  await pushAppleRegistrations(regs);
}

/**
 * After a business changes its card design or rewards: mark every Apple card it has issued as changed
 * and ask those iPhones to download the pass again, so the new colors and pictures show.
 */
export async function refreshAppleCardsForOrg(orgId: string) {
  const regs = await db
    .select({
      id: schema.appleWalletRegistrations.id,
      pushToken: schema.appleWalletRegistrations.pushToken,
      customerId: schema.appleWalletRegistrations.customerId,
    })
    .from(schema.appleWalletRegistrations)
    .innerJoin(schema.customers, eq(schema.customers.id, schema.appleWalletRegistrations.customerId))
    .where(eq(schema.customers.orgId, orgId));
  if (!regs.length) return;
  const ids = [...new Set(regs.map((r) => r.customerId))];
  await db.update(schema.customers).set({ walletUpdatedAt: sql`now()` }).where(inArray(schema.customers.id, ids));
  await pushAppleRegistrations(regs);
}

async function pushAppleRegistrations(regs: { id: string; pushToken: string }[]) {
  const cfg = appleConfig();
  if (!cfg || !regs.length) return;

  const binding = apnsBinding();
  if (binding) {
    await Promise.all(
      regs.map(async (r) => {
        try {
          const res = await binding.fetch(`https://api.push.apple.com/3/device/${r.pushToken}`, {
            method: "POST",
            headers: { "apns-topic": cfg.passTypeId, "content-type": "application/json" },
            body: "{}",
          });
          await handleApnsStatus(r.id, res.status, res.status === 200 ? "" : (await res.text()).slice(0, 200));
        } catch (e) {
          console.error("[wallet] APNs push error", (e as Error).message);
        }
      }),
    );
    return;
  }

  // Node (local dev, tests, other hosts): talk HTTP/2 to APNs with the pass certificate.
  let session: import("node:http2").ClientHttp2Session;
  try {
    const http2 = await import("node:http2");
    session = http2.connect("https://api.push.apple.com", { cert: cfg.cert, key: cfg.key, passphrase: cfg.passphrase });
  } catch (e) {
    console.error("[wallet] APNs push unavailable here (no APNS_CERT binding, no http2)", (e as Error).message);
    return;
  }
  session.on("error", (e) => console.error("[wallet] APNs connection error", e.message));
  try {
    await Promise.all(
      regs.map(
        (r) =>
          new Promise<void>((resolve) => {
            const req = session.request({
              ":method": "POST",
              ":path": `/3/device/${r.pushToken}`,
              "apns-topic": cfg.passTypeId,
              "content-type": "application/json",
            });
            let status = 0;
            req.on("response", (h) => (status = Number(h[":status"])));
            req.setTimeout(10_000, () => req.close());
            req.on("error", () => resolve());
            req.on("close", async () => {
              if (status) await handleApnsStatus(r.id, status);
              resolve();
            });
            req.end("{}");
          }),
      ),
    );
  } finally {
    session.close();
  }
}

// ---------- Google Wallet ----------

function b64url(input: string | Buffer) {
  return Buffer.from(input).toString("base64url");
}

function signJwt(claims: object, privateKey: string) {
  const unsigned = `${b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64url(JSON.stringify(claims))}`;
  const signature = createSign("RSA-SHA256").update(unsigned).sign(privateKey);
  return `${unsigned}.${b64url(signature)}`;
}

export function googleIds(data: CardData, issuerId: string) {
  return { classId: `${issuerId}.lg-${data.org.id}`, objectId: `${issuerId}.lg-${data.customer.id}` };
}

/** Public URL of one of the business's uploaded card images (Google fetches these). */
export function cardImageUrl(orgId: string, name: string, version: number) {
  return appUrl(`/api/wallet/image/${orgId}/${name}?v=${version}`);
}

export function googleLoyaltyClass(data: CardData, issuerId: string) {
  const d = data.design ?? DEFAULT_DESIGN;
  const hasLogo = d.images.includes("google-logo.png");
  const hasHero = d.images.includes("hero.png");
  return {
    id: `${issuerId}.lg-${data.org.id}`,
    issuerName: data.org.name,
    programName: `${data.org.name} Rewards`,
    programLogo: {
      sourceUri: { uri: hasLogo ? cardImageUrl(data.org.id, "google-logo.png", d.version) : appUrl("/wallet/program-logo.png") },
      contentDescription: { defaultValue: { language: "en-US", value: `${data.org.name} logo` } },
    },
    ...(hasHero && {
      heroImage: {
        sourceUri: { uri: cardImageUrl(data.org.id, "hero.png", d.version) },
        contentDescription: { defaultValue: { language: "en-US", value: `${data.org.name}` } },
      },
    }),
    // Google sends its own "nearby" notification around these places.
    ...(data.extras?.nearby && { merchantLocations: data.extras.nearby.places.map((p) => ({ latitude: p.lat, longitude: p.lng })) }),
    hexBackgroundColor: d.backgroundColor,
    reviewStatus: "UNDER_REVIEW",
  };
}

/** The parts of the card that change; also used for updates. */
function googleObjectFields(data: CardData) {
  const s = cardSummary(data);
  return {
    accountId: s.member,
    accountName: s.name,
    loyaltyPoints: { label: "Points", balance: { int: s.balance } },
    textModulesData: [
      ...(s.tier ? [{ id: "tier", header: "Tier", body: s.tierLine ? `${s.tier} · ${s.tierLine}` : s.tier }] : []),
      { id: "reward", header: "Next reward", body: s.nextReward },
      ...(data.extras?.offers ?? []).slice(0, 3).map((o, i) => ({ id: `offer${i}`, header: "Offer", body: offerLine(o) })),
      ...extraLines(data).map((l) => ({ id: l.id, header: l.label, body: l.value })),
      { id: "how", header: "How it works", body: s.howItWorks },
    ],
  };
}

export function googleLoyaltyObject(data: CardData, issuerId: string) {
  const ids = googleIds(data, issuerId);
  return {
    id: ids.objectId,
    classId: ids.classId,
    state: "ACTIVE",
    ...googleObjectFields(data),
    barcode: { type: data.design?.barcode === "code128" ? "CODE_128" : "QR_CODE", value: cardScanValue(data), alternateText: `Member ${memberNumber(data.customer.id)}` },
    linksModuleData: { uris: [{ id: "card", uri: cardUrl(data.customer.id), description: "View your card" }] },
  };
}

/** "Save to Google Wallet" link. Google creates the class and the card the first time it's opened. */
export function googleSaveUrl(data: CardData) {
  const cfg = googleConfig();
  if (!cfg) throw new Error("Google Wallet isn't set up yet");
  const origin = new URL(appUrl("/")).origin;
  const token = signJwt(
    {
      iss: cfg.email,
      aud: "google",
      typ: "savetowallet",
      iat: Math.floor(Date.now() / 1000),
      origins: [origin],
      payload: { loyaltyClasses: [googleLoyaltyClass(data, cfg.issuerId)], loyaltyObjects: [googleLoyaltyObject(data, cfg.issuerId)] },
    },
    cfg.privateKey,
  );
  return `https://pay.google.com/gp/v/save/${token}`;
}

let googleToken: { value: string; expires: number } | null = null;

async function googleAccessToken() {
  const cfg = googleConfig();
  if (!cfg) return null;
  if (googleToken && googleToken.expires > Date.now() + 60_000) return googleToken.value;
  const now = Math.floor(Date.now() / 1000);
  const assertion = signJwt(
    { iss: cfg.email, scope: "https://www.googleapis.com/auth/wallet_object.issuer", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 },
    cfg.privateKey,
  );
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  if (!res.ok) throw new Error(`Google token request failed (${res.status})`);
  const json = (await res.json()) as { access_token: string; expires_in: number };
  googleToken = { value: json.access_token, expires: Date.now() + json.expires_in * 1000 };
  return googleToken.value;
}

/** Update the points on a Google Wallet card that was already saved. */
export async function updateGoogleCard(data: CardData) {
  const cfg = googleConfig();
  if (!cfg) return;
  const token = await googleAccessToken();
  const { objectId } = googleIds(data, cfg.issuerId);
  const res = await fetch(`https://walletobjects.googleapis.com/walletobjects/v1/loyaltyObject/${encodeURIComponent(objectId)}`, {
    method: "PATCH",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(googleObjectFields(data)),
  });
  // 404: the link was handed out but the customer never saved the card.
  if (!res.ok && res.status !== 404) console.error(`[wallet] Google card update failed (${res.status})`);
}

/** After a business changes its card look: update the Google Wallet card design (if it was created). */
export async function updateGoogleClass(orgId: string) {
  const cfg = googleConfig();
  if (!cfg) return;
  const [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, orgId));
  if (!org) return;
  const nearby = nearbyExtras((await getFeatures(orgId)).nearby);
  const data = { org, design: await getCardDesign(orgId), extras: { nearby } } as CardData;
  const cls = googleLoyaltyClass(data, cfg.issuerId);
  const token = await googleAccessToken();
  const res = await fetch(`https://walletobjects.googleapis.com/walletobjects/v1/loyaltyClass/${encodeURIComponent(cls.id)}`, {
    method: "PUT",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(cls),
  });
  // 404: no customer has saved a Google card yet, so the design is created on first save.
  if (!res.ok && res.status !== 404) console.error(`[wallet] Google card design update failed (${res.status})`);
}

/**
 * Put a new offer on one customer's saved wallet cards. iPhones announce it through the changed
 * "Latest offer" field, Android through a message. People who didn't agree to offers get no alert.
 */
export async function announceOfferOnCard(
  customer: Pick<Customer, "id" | "orgId" | "marketingOptIn" | "googleWalletAt">,
  offer: { id: string; title: string; body: string },
) {
  await db.update(schema.customers).set({ walletUpdatedAt: sql`now()` }).where(eq(schema.customers.id, customer.id));
  await syncWalletCard(customer.id);
  const cfg = googleConfig();
  if (!cfg || !customer.googleWalletAt || !customer.marketingOptIn) return;
  const objectId = `${cfg.issuerId}.lg-${customer.id}`;
  const res = await fetch(`https://walletobjects.googleapis.com/walletobjects/v1/loyaltyObject/${encodeURIComponent(objectId)}/addMessage`, {
    method: "POST",
    headers: { authorization: `Bearer ${await googleAccessToken()}`, "content-type": "application/json" },
    // Google allows three of these alerts per card in 24 hours.
    body: JSON.stringify({ message: { id: offer.id, header: offer.title, body: offer.body || "Show your card to use it.", messageType: "TEXT_AND_NOTIFY" } }),
  });
  if (!res.ok && res.status !== 404) console.error(`[wallet] Google offer message failed (${res.status})`);
}

export async function markGoogleCardIssued(customerId: string) {
  await db
    .update(schema.customers)
    .set({ googleWalletAt: sql`coalesce(${schema.customers.googleWalletAt}, now())` })
    .where(eq(schema.customers.id, customerId));
}

// ---------- Keeping cards up to date ----------

/** Push the current balance to every wallet holding this customer's card. */
export async function syncWalletCard(customerId: string) {
  const apple = !!appleConfig();
  const google = !!googleConfig();
  if (!apple && !google) return;
  const data = await getCardData(customerId);
  if (!data) return;
  await Promise.all([
    apple ? pushApple(customerId) : null,
    google && data.customer.googleWalletAt ? updateGoogleCard(data) : null,
  ]);
}

/**
 * Call after a customer's points change. Runs once the response is sent (and the
 * transaction has committed), so the wallets fetch the new balance.
 */
export function scheduleWalletSync(customerId: string) {
  if (!appleConfig() && !googleConfig()) return;
  const run = () => syncWalletCard(customerId).catch((e) => console.error("[wallet] sync failed", e));
  try {
    after(run);
  } catch {
    // Outside a request (scripts, cron helpers): run it now without waiting.
    setTimeout(run, 0);
  }
}
