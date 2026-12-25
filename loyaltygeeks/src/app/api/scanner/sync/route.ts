import { cookies } from "next/headers";
import { z } from "zod";
import { getAuth } from "@/lib/auth";
import { errMsg } from "@/lib/forms";
import { getLocations } from "@/server/queries";
import { isDuplicate, staffPurchase, staffVisit } from "@/server/staff";
import { LOCATION_COOKIE } from "@/app/scanner/auth";

const Scan = z.object({
  clientRef: z.string().min(8).max(64),
  kind: z.enum(["purchase", "visit"]),
  customerId: z.uuid(),
  amountCents: z.number().int().optional(),
  receipt: z.string().nullish(),
  receiptNo: z.string().max(80).nullish(),
  at: z.string().max(40),
  // Missing on scans saved by older versions of the page.
  orgId: z.uuid().optional(),
  locationId: z.uuid().optional(),
});

/** Offline scans from the staff scanner, sent once the phone is back online. */
export async function POST(req: Request) {
  // JSON only: browsers can't send this cross-site without a CORS preflight, which we never allow.
  if (!req.headers.get("content-type")?.startsWith("application/json")) return Response.json({ error: "Bad request" }, { status: 415 });
  const current = await getAuth();
  if (!current) return Response.json({ error: "Log in again to sync" }, { status: 401 });
  const parsed = Scan.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "That scan couldn't be read" }, { status: 400 });
  const scan = parsed.data;
  // The scan counts at the business it was made in, not the one this phone is in now.
  const auth = scan.orgId && scan.orgId !== current.org.id ? await getAuth(scan.orgId) : current;
  if (!auth) return Response.json({ error: "You're no longer on that business's team" }, { status: 403 });
  if (!auth.access && !auth.isAdmin) return Response.json({ error: "This business's plan has ended" }, { status: 403 });

  const locations = await getLocations(auth);
  const picked = (await cookies()).get(LOCATION_COOKIE)?.value;
  const location = locations.find((l) => l.id === auth.locationScope) ?? locations.find((l) => l.id === scan.locationId) ?? locations.find((l) => l.id === picked) ?? locations[0];
  if (!location) return Response.json({ error: "No location to add points at" }, { status: 400 });
  const actor = { orgId: auth.org.id, userId: auth.user.id, locationId: location.id, currency: auth.org.currency, isManager: auth.role !== "staff" };
  const meta = { clientRef: scan.clientRef, offline: true, at: scan.at };

  try {
    const r =
      scan.kind === "purchase"
        ? await staffPurchase(actor, { customerId: scan.customerId, amountCents: scan.amountCents ?? null, receipt: scan.receipt, receiptNo: scan.receiptNo, ...meta })
        : await staffVisit(actor, { customerId: scan.customerId, receipt: scan.receipt, ...meta });
    return Response.json(isDuplicate(r) ? { ok: true, duplicate: true } : { ok: true, points: r.points });
  } catch (e) {
    return Response.json({ error: errMsg(e) }, { status: 422 });
  }
}
