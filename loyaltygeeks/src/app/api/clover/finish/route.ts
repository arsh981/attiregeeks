import { cookies } from "next/headers";
import { getAuth } from "@/lib/auth";
import { appUrl } from "@/server/messaging";
import { CLOVER_PENDING_COOKIE, openPendingGrant, saveCloverConnection } from "@/server/clover";
import { getLocations } from "@/server/queries";

/**
 * After a merchant who installed from Clover logs in to an existing LoyaltyGeeks account:
 * link the Clover approval waiting in their browser to their location.
 */
export async function GET() {
  const go = (kind: "msg" | "error", text: string) =>
    Response.redirect(appUrl(`/dashboard/integrations?${kind}=${encodeURIComponent(text)}`), 303);
  const auth = await getAuth();
  if (!auth) return Response.redirect(appUrl("/login?next=/api/clover/finish"), 303);
  const store = await cookies();
  const grant = await openPendingGrant(store.get(CLOVER_PENDING_COOKIE)?.value);
  if (!grant) return go("error", "That Clover approval expired. Press Connect Clover on your location.");
  if (auth.role !== "owner") return go("error", "Only the owner can connect Clover");
  const locs = await getLocations(auth);
  if (locs.length !== 1) {
    store.delete(CLOVER_PENDING_COOKIE);
    return go("error", "Clover is installed. Now press Connect Clover on the location it belongs to.");
  }
  try {
    const c = await saveCloverConnection({ orgId: auth.org.id, locationId: locs[0].id, grant });
    store.delete(CLOVER_PENDING_COOKIE);
    return go("msg", `Clover${c.merchantName ? ` (${c.merchantName})` : ""} is connected. Sales with a customer attached now earn points.`);
  } catch (e) {
    store.delete(CLOVER_PENDING_COOKIE);
    return go("error", e instanceof Error ? e.message : "Couldn't connect Clover");
  }
}
