/**
 * Light clean-up for product descriptions imported from Shopify (the store's
 * own content): drops scripts, embeds, inline styles and event handlers.
 */
export function sanitizeHtml(html: string) {
  return html
    .replace(/<(script|style|iframe|object|embed|form|meta|link)\b[\s\S]*?(<\/\1>|\/?>)/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/\sstyle\s*=\s*("[^"]*"|'[^']*')/gi, "")
    .replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1="#"');
}
