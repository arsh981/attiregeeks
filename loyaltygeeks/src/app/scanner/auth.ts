import "server-only";
import { redirect } from "next/navigation";
import { getAuth } from "@/lib/auth";

/** Any team member (staff and up). Sends people who aren't logged in to log in and come back here. */
export async function scannerAuth(back: string) {
  const auth = await getAuth();
  if (!auth) redirect(`/login?next=${encodeURIComponent(back)}`);
  if (!auth.access && !auth.isAdmin) redirect("/expired");
  return auth;
}
