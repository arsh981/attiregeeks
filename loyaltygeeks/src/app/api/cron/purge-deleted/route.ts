import { purgeDeletedBusinesses } from "@/server/platform";

/**
 * Daily cleanup (Cloudflare cron trigger): erases businesses whose month to be restored is up.
 * Open on purpose. A call can only do what the daily run would do anyway, and says nothing
 * about which businesses there were.
 */
export async function POST() {
  const erased = await purgeDeletedBusinesses();
  if (erased) console.log(`[cron] erased ${erased} businesses deleted over a month ago`);
  return Response.json({ ok: true });
}
