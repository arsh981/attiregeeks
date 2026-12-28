/** Shared bits for the Privacy Policy, Terms and Support pages. */
export const LEGAL_UPDATED = "December 28, 2026";

export const SUPPORT_EMAIL = "loyaltysupport@attiregeeks.com";
export const SUPPORT_PHONE = "778-909-9555";

/** Where people can reach us about privacy or the terms (LEGAL_CONTACT_EMAIL overrides the support address). */
export function legalContact() {
  return process.env.LEGAL_CONTACT_EMAIL?.trim() || SUPPORT_EMAIL;
}
