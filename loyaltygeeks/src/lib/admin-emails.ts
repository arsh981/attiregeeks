export const normEmail = (e: string) => e.trim().toLowerCase();

/** Admins listed in PLATFORM_ADMIN_EMAILS (comma separated). They can't be removed from the UI. */
export function envAdminEmails() {
  return (process.env.PLATFORM_ADMIN_EMAILS ?? "").split(",").map(normEmail).filter(Boolean);
}
