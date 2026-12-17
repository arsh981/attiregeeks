import { cookies } from "next/headers";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getAuth } from "@/lib/auth";
import { appUrl } from "@/server/messaging";
import { cloverAuthorizeUrl, cloverConfig } from "@/server/clover";
import { CLOVER_STATE_COOKIE } from "@/lib/clover";

/** Owner presses "Connect Clover" on a location: remember which one, then send them to Clover. */
export async function GET(req: Request) {
  const back = (error: string) => Response.redirect(appUrl(`/dashboard/integrations?error=${encodeURIComponent(error)}`), 303);
  const auth = await getAuth();
  if (!auth) return Response.redirect(appUrl("/login"), 303);
  if (auth.role !== "owner") return back("Only the owner can connect Clover");
  if (!cloverConfig()) return back("Clover isn't set up on this platform yet");

  const locationId = new URL(req.url).searchParams.get("location") ?? "";
  const [loc] = /^[0-9a-f-]{36}$/i.test(locationId)
    ? await db
        .select({ id: schema.locations.id })
        .from(schema.locations)
        .where(and(eq(schema.locations.id, locationId), eq(schema.locations.orgId, auth.org.id)))
    : [];
  if (!loc) return back("Pick a location to connect");

  const nonce = crypto.randomUUID();
  (await cookies()).set(CLOVER_STATE_COOKIE, `${nonce}.${loc.id}`, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 15 * 60,
  });
  return Response.redirect(cloverAuthorizeUrl(nonce), 303);
}
