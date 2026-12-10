import { unsubscribeCustomer, verifyUnsubscribeToken } from "@/server/messaging";

/** RFC 8058 one-click unsubscribe (mail apps POST here from the List-Unsubscribe header). */
export async function POST(req: Request) {
  const url = new URL(req.url);
  const c = url.searchParams.get("c") ?? "";
  const t = url.searchParams.get("t") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(c) || !verifyUnsubscribeToken(c, t)) return new Response("Invalid link", { status: 400 });
  await unsubscribeCustomer(c);
  return new Response("You're unsubscribed.");
}
