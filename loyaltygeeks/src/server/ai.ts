import "server-only";
import Anthropic from "@anthropic-ai/sdk";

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
