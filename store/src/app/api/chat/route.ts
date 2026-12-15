import { answerChat, cleanTurns } from "@/server/support-chat";
import { getSite } from "@/server/site";

/** The shop assistant's chat bubble posts the conversation here. */
export async function POST(req: Request) {
  if (process.env.AI_CHAT === "0") return Response.json({ error: "off" }, { status: 404 });
  const raw = await req.text();
  if (raw.length > 12_000) return Response.json({ error: "too long" }, { status: 413 });
  let body: { messages?: unknown } = {};
  try {
    body = JSON.parse(raw);
  } catch {
    return Response.json({ error: "bad request" }, { status: 400 });
  }
  const turns = cleanTurns(body.messages);
  if (!turns.length) return Response.json({ error: "bad request" }, { status: 400 });
  const site = await getSite();
  return Response.json(await answerChat({ turns, brand: site.brand, brands: site.brands, origin: site.origin }));
}
