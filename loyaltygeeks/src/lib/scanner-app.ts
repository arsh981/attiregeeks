import "server-only";
import { headers } from "next/headers";

/**
 * True inside the LoyaltyGeeks Scanner phone app (loyaltygeeks-scanner-app/), which adds
 * "LoyaltyGeeksScanner/1" to its user agent. App pages hide sign-up, plans and the dashboard:
 * the app is for staff only, and the app stores don't allow links to buy a plan elsewhere.
 */
export async function isScannerApp() {
  return ((await headers()).get("user-agent") ?? "").includes("LoyaltyGeeksScanner/");
}
