import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { AUDIENCES, DAY_NAMES, type AudienceKey, type OfferIdea } from "@/lib/features";
import { formatMoney } from "@/lib/loyalty";

const MODEL = "claude-opus-5-5";

export type ReviewForReply = {
  rating: number;
  body: string | null;
  authorName: string | null;
  businessName: string;
  locationName: string | null;
  brandVoice: string;
};

const SYSTEM = `You write public replies to customer reviews on behalf of a local business owner.
Rules:
- Match the brand voice you're given.
- 2 to 4 sentences. Plain text only, no hashtags, no emojis unless the brand voice asks for them.
- Thank the reviewer by first name if one is given.
- Mention one specific thing from the review so it doesn't sound canned.
- For 1-3 star reviews: apologise without making excuses, don't argue, don't admit legal fault, and invite them to get in touch directly so you can make it right. Don't offer refunds or freebies unless the review asks for one; the owner decides that.
- Never invent facts about the business (hours, menu items, staff names) that aren't in the review.
- Reply with the reply text only.`;

export function aiEnabled() {
  return !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

/** Simple fallback so the feature still works without an API key. */
export function templateReply(r: ReviewForReply): string {
  const first = r.authorName?.split(" ")[0];
  const hi = first ? `Hi ${first}, thank` : "Thank";
  if (r.rating >= 4) {
    return `${hi} you so much for the kind words and for choosing ${r.businessName}! We're glad you enjoyed your visit and can't wait to see you again.`;
  }
  return `${hi} you for the honest feedback, and we're sorry your visit to ${r.businessName} fell short. We'd like to make it right, so please reach out to us directly and we'll follow up.`;
}

export async function draftReviewReply(r: ReviewForReply): Promise<{ text: string; source: "ai" | "template" }> {
  if (!aiEnabled()) return { text: templateReply(r), source: "template" };

  const client = new Anthropic();
  const prompt = [
    `Business: ${r.businessName}${r.locationName ? ` (${r.locationName})` : ""}`,
    `Brand voice: ${r.brandVoice}`,
    `Rating: ${r.rating}/5`,
    `Reviewer: ${r.authorName ?? "(no name)"}`,
    `Review: ${r.body?.trim() || "(no text, rating only)"}`,
  ].join("\n");

  try {
    const response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low" },
      system: SYSTEM,
      messages: [{ role: "user", content: prompt }],
    });
    if (response.stop_reason === "refusal") return { text: templateReply(r), source: "template" };
    const text = response.content
      .flatMap((b) => (b.type === "text" ? [b.text] : []))
      .join("")
      .trim();
    return text ? { text, source: "ai" } : { text: templateReply(r), source: "template" };
  } catch (err) {
    console.error("AI reply failed, using template", err);
    return { text: templateReply(r), source: "template" };
  }
}

// ---------- Offer ideas ----------

const OfferIdeas = z.object({
  ideas: z.array(
    z.object({
      audience: z.enum(Object.keys(AUDIENCES) as [AudienceKey, ...AudienceKey[]]),
      title: z.string(),
      message: z.string(),
      days: z.number(),
      when: z.string(),
      why: z.string(),
    }),
  ),
});

/** What the ideas are based on: totals only, never anyone's name, phone or email. */
export type OfferStats = {
  businessName: string;
  brandVoice: string;
  currency: string;
  /** People in each ready-made group. */
  groups: Record<AudienceKey, number>;
  /** Purchases per weekday over the last 60 days, Sunday first. */
  purchasesByDay: number[];
  averageSpendCents: number;
  menu: string[];
  today: string;
};

const IDEAS_SYSTEM = `You suggest loyalty offers to the owner of a small local business, using the numbers you're given.
Give exactly 3 different ideas, best first. For each:
- audience: the group it suits. Never pick a group with 0 people.
- title: the deal in under 50 characters, such as "$5 off this week". Use the business's currency.
- message: one or two short sentences to the customer in the brand voice. Don't repeat the title. No hashtags.
- days: how long the offer should run, 1 to 60.
- when: the best day or time to send it, in a few words.
- why: one sentence to the owner naming the number that led you to it.
Keep discounts sensible for the average purchase. Only mention products on the menu list. Don't invent facts about the business.`;

/** Ideas that need no AI, picked from the same numbers. */
export function templateOfferIdeas(s: OfferStats): OfferIdea[] {
  const off = formatMoney(Math.max(100, Math.round((s.averageSpendCents || 2000) / 500) * 100), s.currency).replace(/\.00$/, "");
  const slow = s.purchasesByDay.indexOf(Math.min(...s.purchasesByDay));
  const ideas: OfferIdea[] = [
    { audience: "lapsed", title: `${off} off your next visit`, message: `We'd love to see you again at ${s.businessName}.`, days: 14, when: "Any weekday morning", why: `People who haven't visited in 30 days: ${s.groups.lapsed}.` },
    { audience: "new", title: `${off} off your second visit`, message: "Thanks for trying us. Come back and see us again.", days: 14, when: "A few days after their visit", why: `People who have only visited once: ${s.groups.new}.` },
    { audience: "regulars", title: `${off} off to say thanks`, message: "You're one of our regulars, and we appreciate it.", days: 7, when: "Start of the month", why: `People who have visited 5 times or more: ${s.groups.regulars}.` },
    { audience: "everyone", title: `${off} off this ${DAY_NAMES[slow]}`, message: "A little something to brighten the week.", days: 7, when: `The day before ${DAY_NAMES[slow]}`, why: `${DAY_NAMES[slow]} is your quietest day.` },
  ];
  return ideas.filter((i) => s.groups[i.audience] > 0).slice(0, 3);
}

export async function suggestOffers(s: OfferStats): Promise<{ ideas: OfferIdea[]; source: "ai" | "template" }> {
  const fallback = { ideas: templateOfferIdeas(s), source: "template" as const };
  if (!aiEnabled()) return fallback;
  try {
    const response = await new Anthropic().beta.messages.parse({
      model: MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low", format: betaZodOutputFormat(OfferIdeas) },
      system: IDEAS_SYSTEM,
      messages: [
        {
          role: "user",
          content: JSON.stringify({
            ...s,
            groups: Object.fromEntries((Object.keys(AUDIENCES) as AudienceKey[]).map((k) => [k, { means: AUDIENCES[k].label, people: s.groups[k] }])),
            purchasesByDay: Object.fromEntries(DAY_NAMES.map((d, i) => [d, s.purchasesByDay[i]])),
            averageSpend: formatMoney(s.averageSpendCents, s.currency),
          }),
        },
      ],
    });
    if (response.stop_reason !== "end_turn" || !response.parsed_output) return fallback;
    const ideas = response.parsed_output.ideas
      .filter((i) => i.title.trim() && s.groups[i.audience] > 0)
      .slice(0, 3)
      .map((i) => ({ ...i, title: i.title.trim().slice(0, 60), message: i.message.trim().slice(0, 300), days: Math.min(60, Math.max(1, Math.round(i.days))) }));
    return ideas.length ? { ideas, source: "ai" } : fallback;
  } catch (err) {
    console.error("AI offer ideas failed, using standard ones", err);
    return fallback;
  }
}
