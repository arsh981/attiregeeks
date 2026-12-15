import Script from "next/script";

/**
 * The same tracking as the Shopify store: Google Analytics 4 + Google Ads (one gtag) and the Meta pixel.
 * IDs come from the live attiregeeks.com; set GA_MEASUREMENT_ID / GOOGLE_ADS_ID / META_PIXEL_ID to "off" to turn one off.
 */
export function trackingIds() {
  const pick = (v: string | undefined, fallback: string) => (v === "off" ? null : v || fallback);
  return {
    ga: pick(process.env.GA_MEASUREMENT_ID, "G-1V0C74P3Y6"),
    ads: pick(process.env.GOOGLE_ADS_ID, "AW-17501535170"),
    meta: pick(process.env.META_PIXEL_ID, "2000468010712008"),
  };
}

export function Analytics() {
  const { ga, ads, meta } = trackingIds();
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
