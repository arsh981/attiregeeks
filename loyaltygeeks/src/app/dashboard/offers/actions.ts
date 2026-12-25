"use server";

import { requireAuth } from "@/lib/auth";
import { back, bool, errMsg, int, str } from "@/lib/forms";
import type { OfferIdea } from "@/lib/features";
import { suggestOffers } from "@/server/ai";
import { getFeatures } from "@/server/features";
import { createOffer, endOffer, listOffers, offerStats, sendPending } from "@/server/offers";
import { refreshAppleCardsForOrg } from "@/server/wallet";

const PAGE = "/dashboard/offers";

export async function sendOffer(fd: FormData) {
  const auth = await requireAuth("manager");
  let msg = "";
  try {
    if (auth.locationScope) throw new Error("Only people who manage every location can send offers");
    const { offer, people } = await createOffer(auth.org.id, {
      title: str(fd, "title"),
      body: str(fd, "body"),
      audience: str(fd, "audience"),
      days: int(fd, "days") ?? 0,
      viaSms: bool(fd, "viaSms"),
      viaEmail: bool(fd, "viaEmail"),
      createdBy: auth.user.id,
    });
    await sendPending(offer.id);
    msg = `“${offer.title}” is now on ${people.toLocaleString("en-US")} customer card${people === 1 ? "" : "s"}`;
  } catch (e) {
    // Keep what they typed.
    const typed = new URLSearchParams(["title", "body", "audience", "days"].map((k) => [k, str(fd, k)]));
    back(`${PAGE}?${typed}`, errMsg(e), "error");
  }
  back(PAGE, msg);
}

/** Carry on with a long list that didn't finish in one go. */
export async function keepSending(fd: FormData) {
  const auth = await requireAuth("manager");
  const mine = (await listOffers(auth.org.id)).find((o) => o.offer.id === str(fd, "id"));
  if (!mine) back(PAGE, "Offer not found", "error");
  await sendPending(mine.offer.id);
  back(PAGE, "Sent some more");
}

export async function stopOffer(fd: FormData) {
  const auth = await requireAuth("manager");
  try {
    if (auth.locationScope) throw new Error("Only people who manage every location can end offers");
    await endOffer(auth.org.id, str(fd, "id"));
    await refreshAppleCardsForOrg(auth.org.id).catch((e) => console.error("[wallet] Apple refresh failed", e));
  } catch (e) {
    back(PAGE, errMsg(e), "error");
  }
  back(PAGE, "Offer ended");
}

export type IdeasState = { ideas?: OfferIdea[]; source?: "ai" | "template"; error?: string };

export async function getIdeas(): Promise<IdeasState> {
  const auth = await requireAuth("manager");
  if (!(await getFeatures(auth.org.id)).ai_offers.enabled) return { error: "Turn on AI offer ideas in Features first" };
  const r = await suggestOffers(await offerStats(auth.org));
  return r.ideas.length ? r : { error: "Add some customers first, then ask again" };
}
