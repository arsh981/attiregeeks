import "server-only";
import { and, count, desc, eq, inArray, isNotNull, isNull, sum } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { normalizeCode } from "@/lib/discount";
import { toCents } from "@/lib/money";
import { startOfDay } from "./admin-lists";

/** The owner's own discount codes, made in /admin/discounts. */

const form = z.object({
  code: z.string().transform(normalizeCode).pipe(z.string().regex(/^[A-Z0-9][A-Z0-9_-]{2,29}$/, "Use 3 to 30 letters, numbers or dashes for the code.")),
  percent: z.coerce.number("Enter the percent off.").int("Use a whole number for the percent.").min(1, "The percent must be from 1 to 90.").max(90, "The percent must be from 1 to 90."),
  minimum: z.string().trim(),
  maxUses: z.string().trim().regex(/^\d{0,6}$/, "Use a whole number for how many times it can be used."),
  lastDay: z.string().trim().regex(/^(\d{4}-\d{2}-\d{2})?$/, "Choose the last day from the calendar."),
});

/** Save a new code. Throws an Error with a message for the owner. */
export async function createCode(input: Record<keyof z.input<typeof form>, string>, now = new Date()) {
  const parsed = form.safeParse(input);
  if (!parsed.success) throw new Error(parsed.error.issues[0].message);
  const { code, percent, minimum, maxUses, lastDay } = parsed.data;
  const minCents = minimum ? toCents(minimum) : 0;
  if (minCents === null || minCents < 0) throw new Error("The minimum spend must be an amount like 50.");
  if (maxUses && Number(maxUses) < 1) throw new Error("It must be usable at least once.");
  const endsAt = lastDay ? endOfDay(lastDay) : null;
  if (endsAt && endsAt <= now) throw new Error("The last day is in the past.");
  const [row] = await db
    .insert(schema.discountCodes)
    .values({ code, percent, minCents, maxUses: maxUses ? Number(maxUses) : null, endsAt })
    .onConflictDoNothing()
    .returning();
  if (!row) throw new Error(`${code} already exists.`);
  return row;
}

/** A code works through its whole last day, in the owner's time zone. */
function endOfDay(day: string) {
  const next = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(next.getTime())) throw new Error("Choose the last day from the calendar.");
  next.setUTCDate(next.getUTCDate() + 1);
  const end = startOfDay(next.toISOString().slice(0, 10));
  if (!end) throw new Error("Choose the last day from the calendar.");
  return end;
}

const paid = inArray(schema.orders.paymentStatus, ["paid", "refunded"]);

export async function listCodes() {
  const codes = await db.select().from(schema.discountCodes).where(isNull(schema.discountCodes.email)).orderBy(desc(schema.discountCodes.createdAt));
  const uses = await db
    .select({ code: schema.orders.discountCode, uses: count(), offCents: sum(schema.orders.discountCents).mapWith(Number) })
    .from(schema.orders)
    .where(and(paid, isNotNull(schema.orders.discountCode)))
    .groupBy(schema.orders.discountCode);
  const byCode = new Map(uses.map((u) => [u.code, u]));
  return codes.map((c) => ({ ...c, uses: byCode.get(c.code)?.uses ?? 0, offCents: byCode.get(c.code)?.offCents ?? 0 }));
}

/** How the new visitor offer is doing: codes given out and codes used. */
export async function offerStats() {
  const [[given], [used]] = await Promise.all([
    db.select({ n: count() }).from(schema.discountCodes).where(isNotNull(schema.discountCodes.email)),
    db
      .select({ n: count() })
      .from(schema.orders)
      .innerJoin(schema.discountCodes, eq(schema.discountCodes.code, schema.orders.discountCode))
      .where(and(paid, isNotNull(schema.discountCodes.email))),
  ]);
  return { given: given.n, used: used.n };
}

const own = (code: string) => and(eq(schema.discountCodes.code, code), isNull(schema.discountCodes.email));

export async function setCodeActive(code: string, active: boolean) {
  await db.update(schema.discountCodes).set({ active }).where(own(code));
}

/** Orders keep the code and the amount it took off. */
export async function deleteCode(code: string) {
  await db.delete(schema.discountCodes).where(own(code));
}
