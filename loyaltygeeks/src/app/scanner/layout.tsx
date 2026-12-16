import type { Metadata, Viewport } from "next";

const base = process.env.BASE_PATH ?? "";

export const metadata: Metadata = {
  title: "LoyaltyGeeks Scanner",
  manifest: `${base}/scanner/manifest.webmanifest`,
  appleWebApp: { capable: true, title: "Scanner", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = { themeColor: "#1e1b4b", width: "device-width", initialScale: 1, maximumScale: 1 };

/** Staff scanner: its own phone app, separate from the dashboard. */
export default function ScannerLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-dvh bg-slate-950 text-white">{children}</div>;
}
