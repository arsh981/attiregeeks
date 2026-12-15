import Script from "next/script";
import { getTheme } from "@/server/theme";

/**
 * The same tracking as the Shopify store: Google Analytics 4 + Google Ads (one gtag) and the Meta pixel.
 * IDs are set in /admin/theme ("Tracking codes"); "off" turns one off. Blank there = GA_MEASUREMENT_ID /
 * GOOGLE_ADS_ID / META_PIXEL_ID in Cloudflare, else the IDs from the old Shopify store.
 */
export async function trackingIds() {
  const { tracking } = await getTheme();
  const valid = { ga: /^G-[A-Z0-9]+$/i, ads: /^AW-\d+$/i, meta: /^\d+$/ };
  const pick = (k: keyof typeof valid) => (valid[k].test(tracking[k]) ? tracking[k] : null);
  return { ga: pick("ga"), ads: pick("ads"), meta: pick("meta") };
}

export async function Analytics() {
  const { ga, ads, meta } = await trackingIds();
  const first = ga ?? ads;
  return (
    <>
      {first && (
        <>
          <Script src={`https://www.googletagmanager.com/gtag/js?id=${first}`} strategy="afterInteractive" />
          <Script id="gtag-init" strategy="afterInteractive">
            {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}window.gtag=gtag;gtag('js',new Date());${ga ? `gtag('config','${ga}');` : ""}${ads ? `gtag('config','${ads}');` : ""}`}
          </Script>
        </>
      )}
      {meta && (
        <Script id="meta-pixel" strategy="afterInteractive">
          {`!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${meta}');fbq('track','PageView');`}
        </Script>
      )}
    </>
  );
}
