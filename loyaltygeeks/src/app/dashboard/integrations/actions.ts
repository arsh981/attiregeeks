"use server";

import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { locationFor, requireAuth } from "@/lib/auth";
import { back, bool, str } from "@/lib/forms";
import { disconnectClover } from "@/server/clover";

export async function disconnectCloverAction(fd: FormData) {
  const auth = await requireAuth("owner");
  await disconnectClover(auth.org.id, str(fd, "locationId"));
  back("/dashboard/integrations", "Clover disconnected. Sales there no longer earn points automatically.");
}

/** Switch sending a location's online orders to its Clover on or off. */
export async function setOrdersToClover(fd: FormData) {
  const auth = await requireAuth("owner");
  const on = bool(fd, "on");
  const loc = await locationFor(auth, str(fd, "locationId"));
  await db.update(schema.locations).set({ ordersToClover: on }).where(eq(schema.locations.id, loc.id));
  back("/dashboard/integrations", on ? `New online orders for ${loc.name} now go to its Clover too` : `Online orders for ${loc.name} no longer go to Clover`);
}
