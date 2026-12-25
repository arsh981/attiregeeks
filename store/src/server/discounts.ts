import "server-only";
import { and, count, eq, gte, inArray, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Brand } from "@/lib/brand";
import { CODE_PARAM, normalizeCode } from "@/lib/discount";
import { appUrl } from "./config";
import { sendEmail } from "./email";
import { unsubscribeUrl } from "./reminders";
import { addSubscriber } from "./subscribers";
import { getTheme } from "./theme";

/**
 * Checking discount codes, and the new visitor offer (the owner's own codes are made in discount-admin.ts).
 * The offer: a shopper leaves their email in the pop-up bar and gets their own code by email.
 * A code belongs to one address and works once, on a first order. /admin/theme sets the percentage and turns
 * the bar off; codes already sent keep the percentage they were sent with.
 */

/** Order emails share Resend's daily allowance, so past this many a day the code is shown on screen instead. */
export const DAILY_EMAIL_CAP = 60;
/** Asking again within this time doesn't send a second email. */
const RESEND_AFTER_MS = 5 * 60_000;
const DAY = 86_400_000;
/** No 0/O or 1/I/L, which are easy to mix up. 32^8 codes, so they can't be guessed. */
const LETTERS = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

export class DiscountError extends Error {}

function newCode() {
  let out = "";
  while (out.length < 8) {
    for (const b of crypto.getRandomValues(new Uint8Array(16))) {
      // Skip the uneven tail so every letter is equally likely.
      if (b < 256 - (256 % LETTERS.length) && out.length < 8) out += LETTERS[b % LETTERS.length];
    }
  }
  return `WELCOME-${out}`;
}

const PAID = ["paid", "refunded"] as const;

/** Has this person bought before? Matches the account or the email used at checkout. */
export async function hasOrdered(who: { email: string; customerId?: string }) {
  const byEmail = sql`lower(${schema.orders.email}) = ${who.email.trim().toLowerCase()}`;
  const order = await db.query.orders.findFirst({
    columns: { number: true },
    where: and(inArray(schema.orders.paymentStatus, [...PAID]), who.customerId ? or(byEmail, eq(schema.orders.customerId, who.customerId)) : byEmail),
  });
  return !!order;
}

/** What a code takes off and the subtotal it needs, or a DiscountError the shopper can read. */
export async function checkCode(input: string, customer?: { id: string; email: string } | null) {
  const code = normalizeCode(input);
  const row = code ? await db.query.discountCodes.findFirst({ where: eq(schema.discountCodes.code, code) }) : null;
  if (!row) throw new DiscountError("That discount code isn't right. Check it and try again.");
  if (!row.active || (row.endsAt && row.endsAt <= new Date())) throw new DiscountError("That discount code has ended.");
  const [used] = await db
    .select({ n: count() })
    .from(schema.orders)
    .where(and(eq(schema.orders.discountCode, code), inArray(schema.orders.paymentStatus, [...PAID])));
  const result = { code, percent: row.percent, minCents: row.minCents };
  if (row.email === null) {
    // The owner's own code: anyone can use it, until its limit.
    if (row.maxUses !== null && used.n >= row.maxUses) throw new DiscountError("That discount code has been used up.");
    return result;
  }
  if (used.n) throw new DiscountError("That discount code has already been used.");
  if ((await hasOrdered({ email: row.email })) || (customer && (await hasOrdered({ email: customer.email, customerId: customer.id })))) {
    throw new DiscountError("That discount code is only for a first order.");
  }
  return result;
}

async function emailedToday(now: Date) {
  const [row] = await db
    .select({ n: count() })
    .from(schema.discountCodes)
    .where(gte(schema.discountCodes.emailedAt, new Date(now.getTime() - DAY)));
  return row.n;
}

/**
 * Give an address its code and email it. The same address always gets the same code.
 * `code` is only returned when the email couldn't go out, so the shopper still gets what they were promised.
 */
export async function claimOffer(input: { email: string; brand: Brand; now?: Date }): Promise<{ emailed: true } | { emailed: false; code: string; percent: number }> {
  const { offer } = await getTheme();
  if (!offer.show) throw new DiscountError("This offer has ended.");
  const now = input.now ?? new Date();
  const email = input.email.trim().toLowerCase();

  await db.insert(schema.discountCodes).values({ code: newCode(), email, percent: offer.percent }).onConflictDoNothing({ target: schema.discountCodes.email });
  const row = await db.query.discountCodes.findFirst({ where: eq(schema.discountCodes.email, email) });
  if (!row) throw new Error("Discount code wasn't saved");
  if (row.emailedAt && now.getTime() - row.emailedAt.getTime() < RESEND_AFTER_MS) return { emailed: true };

  // The bar says that they'll also get news and offers. A problem there must not cost them the code.
  await addSubscriber(email, input.brand, "new-visitor").catch((e) => console.error("Offer sign-up not added to the list", e));

  // Said by email, not on the page, so the page can't be used to find out who shops here.
  const ordered = await hasOrdered({ email });
  if ((await emailedToday(now)) < DAILY_EMAIL_CAP) {
    const sent = await sendEmail({
      to: email,
      brand: input.brand,
      subject: ordered ? "About your discount" : `Your ${row.percent}% off is here`,
      text: (ordered
        ? ["Thanks for coming back! This discount is only for a first order, and you've already shopped with us, so there's no code this time.", "", "You're on our list, so you'll hear about new drops and offers.", "", `Shop AttireGeeks: ${appUrl("/collections/all")}`]
        : [
            `Welcome to AttireGeeks! Here is your code for ${row.percent}% off your first order:`,
            "",
            row.code,
            "",
            `Shop with ${row.percent}% off: ${appUrl(`/collections/all?${CODE_PARAM}=${row.code}`)}`,
            "",
            "The button adds the code to your cart for you. You can also type it in the discount code box in your cart.",
            "",
            "The code works once and is just for you. Shipping isn't discounted.",
          ]
      ).join("\n"),
      unsubscribeUrl: await unsubscribeUrl(email),
    }).catch((e) => (console.error("Discount email failed", e), false));
    if (sent) {
      await db.update(schema.discountCodes).set({ emailedAt: now }).where(eq(schema.discountCodes.email, email));
      return { emailed: true };
    }
  }
  if (ordered) throw new DiscountError("We couldn't send your code right now. Please try again later.");
  return { emailed: false, code: row.code, percent: row.percent };
}
