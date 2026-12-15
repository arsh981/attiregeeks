import "server-only";
import { runChat } from "./ai";

/**
 * Two plain-English sentences for the top of the morning briefing, from
 * Cloudflare Workers AI's free allowance. Null if AI is off or fails; the
 * briefing then goes out without it.
 */
export async function summarize(facts: string): Promise<string | null> {
  if (process.env.OWNER_AI_SUMMARY === "0") return null;
  const out = await runChat(
    [
      {
        role: "system",
        content:
          "You write the first two sentences of a small online store owner's morning briefing. Plain, friendly English. Say what needs doing first. Use only the facts given; never invent numbers, names or orders. No greeting, no lists.",
      },
      { role: "user", content: facts },
    ],
    { maxTokens: 120, timeoutMs: 15_000 },
  );
  return out.text ? out.text.slice(0, 600) : null;
}
