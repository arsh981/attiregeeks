import type { CapacitorConfig } from "@capacitor/cli";

const HOST = "hub.attiregeeks.com";

/**
 * The app opens the live staff scanner, so scanner updates reach phones without a new store
 * release. What's native: the camera scanner, haptics, the icon/launch screen and the page
 * shown when there's no connection.
 */
const config: CapacitorConfig = {
  appId: "com.attiregeeks.loyaltyscanner",
  appName: "LoyaltyGeeks Scanner",
  webDir: "www",
  backgroundColor: "#020617",
  zoomEnabled: false,
  // The website looks for this to switch to app mode (see loyaltygeeks/src/lib/scanner-app.ts).
  appendUserAgent: "LoyaltyGeeksScanner/1",
  server: {
    url: `https://${HOST}/loyalty/scanner`,
    // Login lives outside /scanner. Every other site opens in the phone's browser.
    allowNavigation: [HOST],
    errorPath: "offline.html",
  },
  ios: {
    // With WKAppBoundDomains in Info.plist, lets the scanner's service worker run (offline mode).
    limitsNavigationsToAppBoundDomains: true,
    contentInset: "never",
  },
  plugins: { SystemBars: { style: "DARK" } },
};

export default config;
