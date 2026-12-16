const CARD = /(?:\/scanner\/c|\/dashboard\/customers|\/c)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;

/** Finds the customer id in a scanned loyalty card QR code (new and older card formats). */
export function customerIdFromQr(text: string): string | null {
  return CARD.exec(text)?.[1]?.toLowerCase() ?? null;
}
