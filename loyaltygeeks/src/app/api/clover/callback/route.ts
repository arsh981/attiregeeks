import { cookies } from "next/headers";
import { getAuth } from "@/lib/auth";
import { appUrl } from "@/server/messaging";
import { cloverAuthorizeUrl, connectClover } from "@/server/clover";
import { getLocations } from "@/server/queries";
import { CLOVER_STATE_COOKIE } from "@/lib/clover";

/**
 * Clover sends the owner back here with ?merchant_id=&code=&state= after they approve.
 * Installing from the Clover App Market, or opening the app from the Clover dashboard,
 * lands here with only ?merchant_id=&client_id= (no code): then we ask Clover for a code.
 */
export async function GET(req: Request) {
  const go = (kind: "msg" | "error", text: string) =>
    Response.redirect(appUrl(`/dashboard/integrations?${kind}=${encodeURIComponent(text)}`), 303);
  const q = new URL(req.url).searchParams;
  const code = q.get("code");
  const merchantId = q.get("merchant_id");
  const state = q.get("state");

  const auth = await getAuth();
  if (!auth) return Response.redirect(appUrl("/login"), 303);
  if (auth.role !== "owner") return go("error", "Only the owner can connect Clover");
  if (!merchantId) return go("error", "Clover didn't finish connecting. Please try again.");

  const store = await cookies();
  if (!code && state) return go("error", "Clover didn't send an approval code. Please try again.");
  if (!code) {
    // Keep the location picked on "Connect Clover" if there is one, else use the only location.
    let loc = (store.get(CLOVER_STATE_COOKIE)?.value ?? "").split(".")[1];
    if (!loc) {
      const locs = await getLocations(auth);
      if (locs.length !== 1) return go("error", "Clover is installed. Now press Connect Clover on the location it belongs to.");
      loc = locs[0].id;
    }
    const nonce = crypto.randomUUID();
    store.set(CLOVER_STATE_COOKIE, `${nonce}.${loc}`, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 15 * 60,
    });
    return Response.redirect(cloverAuthorizeUrl(nonce), 303);
  }

  const saved = store.get(CLOVER_STATE_COOKIE)?.value ?? "";
  store.delete(CLOVER_STATE_COOKIE);
  let locationId: string | null = null;
  if (state) {
    const [nonce, loc] = saved.split(".");
    if (!nonce || nonce !== state || !loc) return go("error", "That Clover link expired. Press Connect Clover again.");
    locationId = loc;
  } else {
    // Installed from the Clover App Market (no state). Fine if there is only one location to pick.
    const locs = await getLocations(auth);
    if (locs.length !== 1) return go("error", "Clover is installed. Now press Connect Clover on the location it belongs to.");
    locationId = locs[0].id;
  }

  try {
    const c = await connectClover({ orgId: auth.org.id, locationId, merchantId, code });
    return go("msg", `Clover${c.merchantName ? ` (${c.merchantName})` : ""} is connected. Sales with a customer attached now earn points.`);
  } catch (e) {
    console.error("[clover] connect failed", e);
    return go("error", e instanceof Error ? e.message : "Couldn't connect Clover");
  }
}
