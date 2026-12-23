/**
 * Clean up a pasted Google review link. People often paste it without
 * "https://", and a browser then treats it as a page on our own site (404).
 * Returns null when it isn't a web address.
 */
export function normalizeReviewUrl(raw: string | null | undefined): string | null {
  const v = raw?.trim();
  if (!v) return null;
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(v) ? v : `https://${v.replace(/^\/+/, "")}`);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (!url.hostname.includes(".") || /\s/.test(v)) return null;
    return url.toString();
  } catch {
    return null;
  }
}
