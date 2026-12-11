"use client";

import { useEffect } from "react";

declare global {
  interface Window {
    Tawk_API?: Record<string, unknown>;
    Tawk_LoadStart?: Date;
  }
}

/**
 * Tawk.to live chat (free). The team answers from the tawk.to dashboard or its
 * phone app. Only rendered when TAWK_PROPERTY_ID and TAWK_WIDGET_ID are set.
 * The chat bubble sits just above the WhatsApp button so they don't overlap.
 */
export function LiveChat({ propertyId, widgetId, aboveWhatsApp }: { propertyId: string; widgetId: string; aboveWhatsApp: boolean }) {
  useEffect(() => {
    if (document.getElementById("tawk-to")) return;
    const yOffset = aboveWhatsApp ? 76 : 16;
    window.Tawk_API = window.Tawk_API ?? {};
    window.Tawk_API.customStyle = {
      visibility: {
        desktop: { position: "br", xOffset: 16, yOffset },
        mobile: { position: "br", xOffset: 16, yOffset },
      },
    };
    window.Tawk_LoadStart = new Date();
    const s = document.createElement("script");
    s.id = "tawk-to";
    s.async = true;
    s.src = `https://embed.tawk.to/${encodeURIComponent(propertyId)}/${encodeURIComponent(widgetId)}`;
    s.charset = "UTF-8";
    s.setAttribute("crossorigin", "*");
    document.body.appendChild(s);
  }, [propertyId, widgetId, aboveWhatsApp]);
  return null;
}
