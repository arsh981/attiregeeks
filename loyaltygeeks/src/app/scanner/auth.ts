import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getAuth } from "@/lib/auth";
import { getLocations } from "@/server/queries";
import { listMyBusinesses } from "@/server/team";
import type { Actor } from "@/server/staff";

/** The scanner remembers which branch this phone is at (multi-location businesses). */
export const LOCATION_COOKIE = "lg_scan_loc";

/** Any team member (staff and up). Sends people who aren't logged in to log in and come back here. */
export async function scannerAuth(back: string) {
  const auth = await getAuth();
  if (!auth) redirect(`/login?next=${encodeURIComponent(back)}`);
  if (!auth.access && !auth.isAdmin) redirect("/expired");
  return auth;
}

/**
 * Auth plus the location this phone is working at. Staff tied to one location always
 * get that one; everyone else gets the branch they picked (or the first one).
 */
export async function scannerContext(back: string) {
  const auth = await scannerAuth(back);
  const [locations, businesses] = await Promise.all([getLocations(auth), listMyBusinesses(auth.user.id)]);
  if (!locations.length) redirect(`/scanner/location?error=${encodeURIComponent("Add a location in the dashboard first")}`);
  const picked = (await cookies()).get(LOCATION_COOKIE)?.value;
  const location = locations.find((l) => l.id === auth.locationScope) ?? locations.find((l) => l.id === picked) ?? locations[0]!;
  const isManager = auth.role !== "staff";
  const actor: Actor = { orgId: auth.org.id, userId: auth.user.id, locationId: location.id, currency: auth.org.currency, isManager };
  return {
    auth,
    locations,
    /** Every business this login belongs to. */
    businesses,
    location,
    actor,
    /** More than one branch to choose from and none picked yet. */
    needsPick: locations.length > 1 && !auth.locationScope && !locations.some((l) => l.id === picked),
    isManager,
    /** What this person has to show for a sale to earn points (see "Points security" on the program page). */
    proof: {
      receiptNo: auth.org.requireSaleProof,
      photo: auth.org.requireReceiptPhoto || (auth.org.requireSaleProof && !isManager),
      checkIns: auth.org.visitPoints > 0 && (isManager || !auth.org.requireSaleProof),
    },
  };
}
