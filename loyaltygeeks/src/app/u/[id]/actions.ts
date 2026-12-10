"use server";

import { redirect } from "next/navigation";
import { str } from "@/lib/forms";
import { unsubscribeCustomer, verifyUnsubscribeToken } from "@/server/messaging";

export async function confirmUnsubscribe(fd: FormData) {
  const id = str(fd, "id");
  const t = str(fd, "t");
  if (/^[0-9a-f-]{36}$/i.test(id) && verifyUnsubscribeToken(id, t)) await unsubscribeCustomer(id);
  redirect(`/u/${id}?t=${encodeURIComponent(t)}&done=1`);
}
