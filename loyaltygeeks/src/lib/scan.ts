const CARD = /(?:\/scanner\/c|\/dashboard\/customers|\/c)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;
const GIFT = /\/g\/([A-Z0-9-]{12,16})(?:[/?#]|$)/i;

/** Finds the customer id in a scanned loyalty card QR code (new and older card formats). */
export function customerIdFromQr(text: string): string | null {
  return CARD.exec(text)?.[1]?.toLowerCase() ?? null;
}

/** "abcd efgh-jkmn" -> "ABCD-EFGH-JKMN". Null unless it's 12 letters/digits. */
export function normalizeGiftCode(raw: string | null | undefined): string | null {
  const s = (raw ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (s.length !== 12) return null;
  return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}`;
}

/** Finds the gift card code in a scanned gift card QR code. */
export function giftCodeFromQr(text: string): string | null {
  return normalizeGiftCode(GIFT.exec(text)?.[1]);
}

/** A member number from a barcode card or typed by staff: 8 letters/digits (0-9, A-F). */
export function memberNumberFrom(text: string): string | null {
  const s = text.trim().replace(/[\s-]/g, "").toUpperCase();
  return /^[0-9A-F]{8}$/.test(s) ? s : null;
}

export type ScanTarget = { kind: "customer"; id: string } | { kind: "member"; code: string } | { kind: "gift"; code: string };

/** Where the staff scanner opens a scanned card. Member numbers are looked up by /scanner/m. */
export function scanPath(target: ScanTarget): string {
  if (target.kind === "customer") return `/scanner/c/${target.id}`;
  return `/scanner/${target.kind === "member" ? "m" : "g"}/${target.code}`;
}

/** What a scanned QR code or barcode points at, for the staff scanner. */
export function scanTarget(text: string): ScanTarget | null {
  const id = customerIdFromQr(text);
  if (id) return { kind: "customer", id };
  const member = memberNumberFrom(text);
  if (member) return { kind: "member", code: member };
  const code = giftCodeFromQr(text);
  if (code) return { kind: "gift", code };
  return null;
}
