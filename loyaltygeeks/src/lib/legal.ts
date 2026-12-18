/** Shared bits for the Privacy Policy and Terms pages. */
export const LEGAL_UPDATED = "December 17, 2026";

/** Where people can reach us about privacy or the terms. Set LEGAL_CONTACT_EMAIL to show an address. */
export function legalContact() {
  return process.env.LEGAL_CONTACT_EMAIL?.trim() || null;
}
