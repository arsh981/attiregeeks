import "server-only";
import { assertLocationAccess, type AuthContext } from "@/lib/auth";
import { str } from "@/lib/forms";
import { getLocations } from "./queries";
import type { Actor } from "./staff";

/** Whatever someone does at the counter from the dashboard counts against the chosen location. */
export async function actorFor(auth: AuthContext, fd: FormData): Promise<Actor> {
  const locations = await getLocations(auth);
  const locationId = str(fd, "locationId") || auth.locationScope || locations[0]?.id;
  if (!locationId || !locations.some((l) => l.id === locationId)) throw new Error("Pick a location");
  assertLocationAccess(auth, locationId);
  return { orgId: auth.org.id, userId: auth.user.id, locationId, currency: auth.org.currency, isManager: auth.role !== "staff" };
}

/**
 * Can this person add a purchase from the dashboard? It has no camera, so staff who need a
 * receipt photo use the scanner; managers type the receipt number.
 */
export function canAddAtDesk(auth: AuthContext) {
  return auth.role !== "staff" || !(auth.org.requireSaleProof || auth.org.requireReceiptPhoto);
}
