import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";

/**
 * Cloudflare Workers AI, kept inside the free daily allowance (10,000
 * "neurons", resetting at 00:00 UTC). The store is on the paid Workers plan,
 * where use beyond that is billed, so every call is counted in `ai_usage` and
 * refused once the day's budget (AI_DAILY_NEURONS, default 9,000) is reached.
 * Callers then fall back to answers without AI.
 */
export const CHAT_MODEL = "@cf/meta/llama-3.1-8b-instruct-fp8-fast";
// Cloudflare's price list for this model, in neurons per million tokens.
const NEURONS_PER_M_IN = 4119;
const NEURONS_PER_M_OUT = 34868;

type AiBinding = { run(model: string, input: unknown): Promise<unknown> };
export type AiMessage = { role: "system" | "user" | "assistant"; content: string };

let testBinding: AiBinding | null | undefined;
/** Tests can plug in a fake. */
export function useAiBinding(b: AiBinding | null | undefined) {
  testBinding = b;
}

function binding(): AiBinding | null {
  if (testBinding !== undefined) return testBinding;
  try {
    return (getCloudflareContext().env as unknown as { AI?: AiBinding }).AI ?? null;
  } catch {
    return null;
  }
}

export function dailyBudget() {
  const n = Number(process.env.AI_DAILY_NEURONS);
  return Number.isFinite(n) && n >= 0 ? Math.min(n, 10_000) : 9_000;
}

const today = (now: Date) => now.toISOString().slice(0, 10);
const estimateTokens = (text: string) => Math.ceil(text.length / 3.5);
export const neuronsFor = (tokensIn: number, tokensOut: number) => (tokensIn * NEURONS_PER_M_IN + tokensOut * NEURONS_PER_M_OUT) / 1_000_000;

export async function usedToday(now = new Date()) {
  const [row] = await db.select().from(schema.aiUsage).where(eq(schema.aiUsage.day, today(now)));
  return row?.neurons ?? 0;
}

async function addUsage(neurons: number, now: Date) {
  const n = Math.ceil(neurons);
  await db
    .insert(schema.aiUsage)
    .values({ day: today(now), neurons: n })
    .onConflictDoUpdate({ target: schema.aiUsage.day, set: { neurons: sql`${schema.aiUsage.neurons} + ${n}` } });
}

export type AiResult = { text: string; neurons: number } | { text: null; reason: "off" | "budget" | "error" };

/** One chat completion, or null text when AI is off, over budget or failing. */
export async function runChat(messages: AiMessage[], opts: { maxTokens: number; now?: Date; timeoutMs?: number }): Promise<AiResult> {
  const now = opts.now ?? new Date();
  const ai = binding();
  if (!ai) return { text: null, reason: "off" };
  const inTokens = estimateTokens(messages.map((m) => m.content).join("\n"));
  // Reserve the worst case before calling, so we can never pass the budget.
  if ((await usedToday(now)) + neuronsFor(inTokens, opts.maxTokens) > dailyBudget()) return { text: null, reason: "budget" };
  try {
    const out = (await Promise.race([
      ai.run(CHAT_MODEL, { messages, max_tokens: opts.maxTokens, temperature: 0.3 }),
      new Promise((resolve) => setTimeout(() => resolve(null), opts.timeoutMs ?? 20_000)),
    ])) as { response?: string; usage?: { prompt_tokens?: number; completion_tokens?: number } } | null;
    const text = out?.response?.trim() ?? "";
    const neurons = neuronsFor(out?.usage?.prompt_tokens ?? inTokens, out?.usage?.completion_tokens ?? estimateTokens(text));
    await addUsage(out ? neurons : neuronsFor(inTokens, opts.maxTokens), now);
    if (!text) return { text: null, reason: "error" };
    return { text, neurons };
  } catch (e) {
    console.error("Workers AI failed", e);
    return { text: null, reason: "error" };
  }
}
