/**
 * One spelling for a receipt number, so "#00-1042" and "1042" count as the same receipt.
 * Null when it can't be one (there has to be a digit in it).
 */
export function normalizeReceiptNo(v: string | null | undefined): string | null {
  const s = (v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^0+(?=.)/, "");
  return /\d/.test(s) && s.length <= 40 ? s : null;
}
