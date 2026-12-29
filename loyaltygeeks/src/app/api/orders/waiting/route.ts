import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getAuth } from "@/lib/auth";
import { formatMoney } from "@/lib/loyalty";
import { getWaitingOrders } from "@/server/queries";
import { isPushEndpoint } from "@/server/order-push";
import { isUuid } from "@/server/wallet";

async function answer(orgId: string, locationId: string | null) {
  const auth = await getAuth(orgId);
  if (!auth || (!auth.access && !auth.isAdmin)) return new Response("Not found", { status: 404 });
  const orders = await getWaitingOrders(auth, locationId);
  return Response.json(
    {
      orders: orders.map((o) => ({
        id: o.id,
        number: o.number,
        location: o.location,
        total: formatMoney(o.totalCents, auth.org.currency),
        delivery: o.fulfillment === "delivery",
      })),
    },
    { headers: { "cache-control": "private, no-store" } },
  );
}

/** Online orders nobody has started, for the alert on open dashboard pages (?org=&loc=). */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const org = sp.get("org") ?? "";
  const loc = sp.get("loc") || null;
  if (!isUuid(org) || (loc && !isUuid(loc))) return new Response("Not found", { status: 404 });
  return answer(org, loc);
}

/** The same for the service worker, which only knows its own push address. Still needs the sign-in. */
export async function POST(req: Request) {
  const { endpoint } = (await req.json().catch(() => ({}))) ?? {};
  if (!isPushEndpoint(endpoint)) return new Response("Not found", { status: 404 });
  const S = schema.orderPushSubscriptions;
  const [s] = await db.select({ orgId: S.orgId, locationId: S.locationId }).from(S).where(eq(S.endpoint, endpoint));
  if (!s) return new Response("Not found", { status: 404 });
  return answer(s.orgId, s.locationId);
}
