import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { AdminBanner } from "@/components/admin-banner";
import { TabBar } from "./nav";

const base = process.env.BASE_PATH ?? "";

export const metadata: Metadata = {
  title: "LoyaltyGeeks Scanner",
  manifest: `${base}/scanner/manifest.webmanifest`,
  appleWebApp: { capable: true, title: "Scanner", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = { themeColor: "#020617", width: "device-width", initialScale: 1, maximumScale: 1, viewportFit: "cover" };

/** Staff scanner: its own phone app, separate from the dashboard. */
export default function ScannerLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-scanner min-h-dvh text-white selection:bg-fuchsia-500/40">
      <Suspense>
        <AdminBanner />
      </Suspense>
      {children}
      <TabBar />
    </div>
  );
}
