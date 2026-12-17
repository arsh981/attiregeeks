"use server";

import { requireAuth } from "@/lib/auth";
import { back, str } from "@/lib/forms";
import { disconnectClover } from "@/server/clover";

export async function disconnectCloverAction(fd: FormData) {
  const auth = await requireAuth("owner");
  await disconnectClover(auth.org.id, str(fd, "locationId"));
  back("/dashboard/integrations", "Clover disconnected. Sales there no longer earn points automatically.");
}
