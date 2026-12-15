import "server-only";

/**
 * "Sign in with Google" (OpenID Connect, authorization-code flow with PKCE).
 * Needs GOOGLE_CLIENT_ID and the secret GOOGLE_CLIENT_SECRET from a Google Cloud OAuth client
 * whose redirect URI is <site>/api/auth/google/callback.
 */
export function googleEnabled() {
  return !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

const b64url = (b: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export async function pkcePair() {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  return { verifier, challenge };
}

export function googleAuthUrl(p: { redirectUri: string; state: string; challenge: string }) {
  const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  u.searchParams.set("client_id", process.env.GOOGLE_CLIENT_ID!);
  u.searchParams.set("redirect_uri", p.redirectUri);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", "openid email profile");
  u.searchParams.set("state", p.state);
  u.searchParams.set("code_challenge", p.challenge);
  u.searchParams.set("code_challenge_method", "S256");
  u.searchParams.set("prompt", "select_account");
  return u.toString();
}

export type GoogleProfile = { sub: string; email: string; name: string | null };

/**
 * Swaps the code for an ID token. The token comes straight from Google over TLS,
 * so its claims are trusted after checking who it was issued by and for.
 */
export async function googleProfile(p: { code: string; verifier: string; redirectUri: string }): Promise<GoogleProfile> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code: p.code,
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: p.redirectUri,
      grant_type: "authorization_code",
      code_verifier: p.verifier,
    }),
  });
  if (!res.ok) throw new Error(`Google token exchange failed (${res.status})`);
  const { id_token } = (await res.json()) as { id_token?: string };
  if (!id_token) throw new Error("Google sent no ID token");
  return parseGoogleIdToken(id_token, process.env.GOOGLE_CLIENT_ID!);
}

export function parseGoogleIdToken(idToken: string, clientId: string, now = Date.now()): GoogleProfile {
  const part = idToken.split(".")[1];
  if (!part) throw new Error("Bad ID token");
  const json = new TextDecoder().decode(Uint8Array.from(atob(part.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)));
  const c = JSON.parse(json) as { iss?: string; aud?: string; exp?: number; sub?: string; email?: string; email_verified?: boolean | string; name?: string };
  if (c.iss !== "https://accounts.google.com" && c.iss !== "accounts.google.com") throw new Error("ID token not from Google");
  if (c.aud !== clientId) throw new Error("ID token is for another app");
  if (!c.exp || c.exp * 1000 < now) throw new Error("ID token expired");
  if (!c.sub || !c.email) throw new Error("ID token has no account");
  if (c.email_verified !== true && c.email_verified !== "true") throw new Error("Google email isn't verified");
  return { sub: c.sub, email: c.email, name: c.name ?? null };
}
