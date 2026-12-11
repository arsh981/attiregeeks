import type { Metadata } from "next";
import { Inter, Montserrat } from "next/font/google";
import { getSite } from "@/server/site";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const montserrat = Montserrat({ variable: "--font-montserrat", subsets: ["latin"], weight: ["600", "700", "800"] });

export async function generateMetadata(): Promise<Metadata> {
  const site = await getSite();
  return { title: { default: `${site.name} | ${site.tagline}`, template: `%s | ${site.name}` }, description: site.tagline };
}

/** Shared shell. The storefront look lives in (shop)/layout.tsx; /admin stays plain. */
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} ${montserrat.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col bg-white font-sans text-ink">{children}</body>
    </html>
  );
}
