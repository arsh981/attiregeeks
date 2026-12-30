/** The store's WhatsApp Channel: its link is set in /admin/theme and offers for it are written in /admin/discounts. */

export const CHANNEL_LABEL = "Get offers on WhatsApp";

export const CHANNEL_RE = /^https:\/\/(www\.)?whatsapp\.com\/channel\/[A-Za-z0-9_-]+$/;

/** Accepts the link as people paste it: without https://, or with tracking or a slash at the end. */
export function cleanChannelLink(pasted: string) {
  const link = pasted.trim().replace(/[?#].*$/, "").replace(/\/+$/, "");
  return link && !/^https?:\/\//i.test(link) ? `https://${link}` : link.replace(/^http:/i, "https:");
}

/** The post for one discount code. WhatsApp shows *text* in bold. */
export function offerMessage(o: { code: string; percent: number; minimum: string; lastDay: string; link: string }) {
  return [
    `*${o.percent}% off at AttireGeeks*`,
    "",
    `Use code *${o.code}* in your cart, or tap the link and it's added for you.`,
    ...(o.minimum ? [`On orders of ${o.minimum} or more.`] : []),
    ...(o.lastDay ? [`Last day: ${o.lastDay}.`] : []),
    "",
    o.link,
  ].join("\n");
}
