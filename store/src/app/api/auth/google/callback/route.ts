import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { safeNext, startCustomerSession } from "@/lib/customer-auth";
import { signInWithGoogle } from "@/server/accounts";
import { googleProfile } from "@/server/google-auth";

const COOKIE = "ag_google";

/** Google sends the shopper back here after they pick an account. */
export async function GET(req: NextRequest) {
  const origin = req.nextUrl.origin;
  const jar = await cookies();
  const raw = jar.get(COOKIE)?.value;
  jar.delete({ name: COOKIE, path: "/api/auth/google" });
  const fail = () => NextResponse.redirect(`${origin}/account/login?error=google`);
  let saved: { state?: string; verifier?: string; next?: string } = {};
  try {
    saved = raw ? JSON.parse(raw) : {};
  } catch {
    return fail();
  }
  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  if (!code || !state || !saved.state || state !== saved.state || !saved.verifier) return fail();
  try {
    const profile = await googleProfile({ code, verifier: saved.verifier, redirectUri: `${origin}/api/auth/google/callback` });
    const customer = await signInWithGoogle(profile);
    await startCustomerSession(customer.id);
  } catch (e) {
    console.error("Google sign-in failed", e);
    return fail();
  }
  return NextResponse.redirect(`${origin}${safeNext(saved.next)}`);
}
