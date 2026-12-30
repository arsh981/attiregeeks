import { cookies } from "next/headers";
import { getAuth } from "@/lib/auth";
import { appUrl } from "@/server/messaging";
import {
  CLOVER_PENDING_COOKIE,
  cloverAuthorizeUrl,
  connectClover,
  exchangeCloverCode,
  pendingCookieOptions,
  sealPendingGrant,
} from "@/server/clover";
import { getLocations } from "@/server/queries";
import { CLOVER_STATE_COOKIE } from "@/lib/clover";

const stateCookie = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: 15 * 60,
};

/**
 * Clover sends the owner back here with ?merchant_id=&code=&state= after they approve.
 * Installing from the Clover App Market, or opening the app from the Clover dashboard,
 * lands here with only ?merchant_id=&client_id= (no code): then we ask Clover for a code.
 *
 * Merchants with no LoyaltyGeeks login yet (new installs from Clover) approve first, then
 * get a sign-up form pre-filled from their Clover details, and Clover connects when they finish.
 */
export async function GET(req: Request) {
  const go = (kind: "msg" | "error", text: string) =>
    Response.redirect(appUrl(`/dashboard/integrations?${kind}=${encodeURIComponent(text)}`), 303);
  const q = new URL(req.url).searchParams;
  const code = q.get("code");
  const merchantId = q.get("merchant_id");
  const state = q.get("state");
  const store = await cookies();

  const auth = await getAuth();
  if (!auth) {
    if (!merchantId) return Response.redirect(appUrl("/signup"), 303);
    if (!code) {
      // Get Clover's approval first, so sign-up can be pre-filled from the merchant's details.
      const nonce = crypto.randomUUID();
      store.set(CLOVER_STATE_COOKIE, `${nonce}.`, stateCookie);
      return Response.redirect(cloverAuthorizeUrl(nonce), 303);
    }
    const saved = store.get(CLOVER_STATE_COOKIE)?.value ?? "";
    store.delete(CLOVER_STATE_COOKIE);
    if (state && saved.split(".")[0] !== state) return Response.redirect(appUrl("/signup?error=That Clover link expired. Open the app from Clover again."), 303);
    try {
      const grant = await exchangeCloverCode(merchantId, code);
      store.set(CLOVER_PENDING_COOKIE, await sealPendingGrant(grant), pendingCookieOptions);
    } catch (e) {
      console.error("[clover] install approval failed", e);
      return Response.redirect(appUrl("/signup?error=Clover didn't finish connecting. Open the app from Clover again."), 303);
    }
    return Response.redirect(appUrl("/signup?clover=1"), 303);
  }

  if (auth.role !== "owner") return go("error", "Only the owner can connect Clover");
  if (!merchantId) return go("error", "Clover didn't finish connecting. Please try again.");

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
    store.set(CLOVER_STATE_COOKIE, `${nonce}.${loc}`, stateCookie);
    return Response.redirect(cloverAuthorizeUrl(nonce), 303);
  }

  const saved = store.get(CLOVER_STATE_COOKIE)?.value ?? "";
  store.delete(CLOVER_STATE_COOKIE);
  let locationId: string | null = null;
  const [nonce, savedLoc] = saved.split(".");
  if (state && nonce === state && savedLoc) {
    locationId = savedLoc;
  } else if (state && nonce !== state) {
    return go("error", "That Clover link expired. Press Connect Clover again.");
  } else {
    // Installed from the Clover App Market (no location picked). Fine if there is only one location.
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
