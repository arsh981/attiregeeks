import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";

/**
 * A short plain-English summary from Cloudflare Workers AI (free daily
 * allowance: 10,000 "neurons"; one briefing uses well under 100). Optional:
 * without the AI binding, or if it fails or is slow, we return null and the
 * briefing goes out without it.
 */
const MODEL = "@cf/meta/llama-3.1-8b-instruct-fp8-fast";

type AiBinding = { run(model: string, input: unknown): Promise<unknown> };

function aiBinding(): AiBinding | null {
  try {
    return ((getCloudflareContext().env as unknown as { AI?: AiBinding }).AI) ?? null;
  } catch {
    return null;
  }
}

export async function summarize(facts: string): Promise<string | null> {
  if (process.env.OWNER_AI_SUMMARY === "0") return null;
  const ai = aiBinding();
  if (!ai) return null;
  try {
    const out = (await Promise.race([
      ai.run(MODEL, {
        max_tokens: 120,
        messages: [
          {
            role: "system",
            content:
              "You write the first two sentences of a small online store owner's morning briefing. Plain, friendly English. Say what needs doing first. Use only the facts given; never invent numbers, names or orders. No greeting, no lists.",
          },
          { role: "user", content: facts },
        ],
      }),
      new Promise((resolve) => setTimeout(() => resolve(null), 15_000)),
    ])) as { response?: string } | null;
    const text = out?.response?.trim();
    return text ? text.slice(0, 600) : null;
  } catch (e) {
    console.error("AI summary failed", e);
    return null;
  }
}
