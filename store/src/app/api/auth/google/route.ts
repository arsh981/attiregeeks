import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { safeNext } from "@/lib/customer-auth";
import { googleAuthUrl, googleEnabled, pkcePair } from "@/server/google-auth";
import { newToken } from "@/server/accounts";

export const GOOGLE_COOKIE = "ag_google";

/** Starts "Continue with Google". */
export async function GET(req: NextRequest) {
  const origin = req.nextUrl.origin;
  if (!googleEnabled()) return NextResponse.redirect(`${origin}/account/login?error=google-off`);
  const { verifier, challenge } = await pkcePair();
  const state = newToken();
  const next = safeNext(req.nextUrl.searchParams.get("next"));
  (await cookies()).set(GOOGLE_COOKIE, JSON.stringify({ state, verifier, next }), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/auth/google",
    maxAge: 600,
  });
  return NextResponse.redirect(googleAuthUrl({ redirectUri: `${origin}/api/auth/google/callback`, state, challenge }));
}
