import { currentCustomer } from "@/lib/customer-auth";
import { saveCart } from "@/server/reminders";
import type { SavedCartItem } from "@/db/schema";

/** The signed-in customer's saved cart, so another device can pick it up. */
export async function GET() {
  const c = await currentCustomer();
  return Response.json({ items: c?.cart ?? [] });
}

/** Saves the browser cart for a signed-in customer (for the cart reminder). Anonymous carts stay in the browser only. */
export async function POST(req: Request) {
  const c = await currentCustomer();
  if (!c) return Response.json({ saved: false });
  const body = (await req.json().catch(() => null)) as { items?: SavedCartItem[] } | null;
  if (!Array.isArray(body?.items)) return new Response("Bad cart", { status: 400 });
  await saveCart(c.id, body.items);
  return Response.json({ saved: true });
}
