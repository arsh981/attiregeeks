import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { currentSessionId, getAuth, locationFor } from "@/lib/auth";
import { isPushEndpoint, pushKey, saveSubscription } from "@/server/order-push";
import { isUuid } from "@/server/wallet";

const no = (status = 404) => new Response(null, { status });

/** The public key a browser needs to sign up for order notifications. */
export async function GET() {
  if (!(await getAuth())) return no();
  return Response.json({ key: (await pushKey()).publicKey }, { headers: { "cache-control": "private, no-store" } });
}

/** Notify this browser about new online orders, for one location or all of them. */
export async function POST(req: Request) {
  const { endpoint, orgId, locationId } = (await req.json().catch(() => ({}))) ?? {};
  if (!isPushEndpoint(endpoint) || !isUuid(orgId)) return no(400);
  const auth = await getAuth(orgId);
  const sessionId = await currentSessionId();
  // An admin looking into someone else's business hears its orders on the open page only.
  if (!auth || auth.viaAdmin || !sessionId) return no();
  try {
    if (locationId) await locationFor(auth, String(locationId));
  } catch {
    return no();
  }
  await saveSubscription({ endpoint, sessionId, orgId: auth.org.id, locationId: locationId || null });
  return no(204);
}

export async function DELETE(req: Request) {
  const { endpoint } = (await req.json().catch(() => ({}))) ?? {};
  const sessionId = await currentSessionId();
  if (!isPushEndpoint(endpoint) || !sessionId) return no();
  const S = schema.orderPushSubscriptions;
  await db.delete(S).where(and(eq(S.endpoint, endpoint), eq(S.sessionId, sessionId)));
  return no(204);
}
