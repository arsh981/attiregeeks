"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { checkReviewToken, decideDraft, draftsByIds, type ReviewAction } from "@/server/design-bot";

/** Runs when the owner presses the button on /designs/review (the email links there; a page load never changes anything). */
export async function reviewDesignsAction(form: FormData) {
  const ids = String(form.get("d") ?? "");
  const action = String(form.get("a") ?? "") as ReviewAction;
  const token = String(form.get("t") ?? "");
  if ((action !== "approve" && action !== "skip") || !(await checkReviewToken(ids, action, token))) redirect("/designs/review?error=link");
  let done = 0;
  for (const d of await draftsByIds(ids.split(".").filter(Boolean))) {
    await decideDraft(d, action);
    done++;
  }
  revalidatePath("/", "layout");
  redirect(`/designs/review?d=${ids}&a=${action}&t=${token}&done=${done}`);
}
