import type { Metadata } from "next";
import { Geist } from "next/font/google";
import { Suspense } from "react";
import { ProgressBar } from "@/components/progress-bar";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });

// Everything reads live data (orders, points, logins), so never prerender at build time.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "LoyaltyGeeks",
  description: "Online ordering, loyalty points, CRM and AI review replies for local businesses and franchises.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} h-full antialiased`}>
      <body className="min-h-full bg-slate-50 font-sans text-slate-900">
        <Suspense>
          <ProgressBar />
        </Suspense>
        {children}
      </body>
    </html>
  );
}
