import "server-only";
import { and, eq, inArray, like, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { cleanEmail, cleanPhone, IMPORT_BATCH, MAX_IMPORT_POINTS, parseBirthday, type ImportRow } from "@/lib/customer-import";
import { applyPoints } from "@/server/customers";

export type ImportResult = {
  created: number;
  /** Already in the customer list: blanks filled in, points added on top. */
  matched: number;
  pointsAdded: number;
  /** Matched customers whose old balance was brought over by an earlier import. */
  alreadyImported: number;
};

export const IMPORT_NOTE = "Imported balance";
const c = schema.customers;

/**
 * Add one batch of customers from another loyalty program. Safe to run again with the same
 * file: a customer's old balance is only ever added once. Sends no messages, and never
 * re-subscribes someone who unsubscribed.
 */
export async function importCustomers(
  orgId: string,
  input: ImportRow[],
  opts: { source?: string | null; homeLocationId?: string | null } = {},
): Promise<ImportResult> {
  if (!Array.isArray(input) || input.length > IMPORT_BATCH) throw new Error("Too many customers in one go");
  const source = String(opts.source ?? "").trim().slice(0, 60);
  const note = source ? `${IMPORT_NOTE} from ${source}` : IMPORT_NOTE;

  // The rows come from the browser, so check everything again.
  const rows = input
    .map((r) => ({
      name: typeof r.name === "string" ? r.name.trim().slice(0, 120) || null : null,
      phone: cleanPhone(typeof r.phone === "string" ? r.phone : null),
      email: cleanEmail(typeof r.email === "string" ? r.email : null),
      birthday: parseBirthday(typeof r.birthday === "string" ? r.birthday : null),
      points: r.points,
      optIn: r.optIn === true,
    }))
    .filter((r) => r.phone || r.email);
  if (rows.some((r) => !Number.isInteger(r.points) || r.points < 0 || r.points > MAX_IMPORT_POINTS)) throw new Error("A points balance isn't valid");
  const result: ImportResult = { created: 0, matched: 0, pointsAdded: 0, alreadyImported: 0 };
  if (rows.length === 0) return result;

  await db.transaction(async (tx) => {
    // One import at a time per business, so a double click can't add balances twice.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"import:" + orgId}))`);

    const phones = rows.flatMap((r) => r.phone ?? []);
    const emails = rows.flatMap((r) => r.email ?? []);
    const existing = await tx
      .select()
      .from(c)
      .where(and(eq(c.orgId, orgId), or(phones.length ? inArray(c.phone, phones) : undefined, emails.length ? inArray(c.email, emails) : undefined)));
    const byPhone = new Map(existing.filter((e) => e.phone).map((e) => [e.phone!, e]));
    const byEmail = new Map(existing.filter((e) => e.email).map((e) => [e.email!, e]));
    const importedBefore = new Set(
      existing.length
        ? (
            await tx
              .selectDistinct({ id: schema.pointsTransactions.customerId })
              .from(schema.pointsTransactions)
              .where(
                and(
                  eq(schema.pointsTransactions.orgId, orgId),
                  like(schema.pointsTransactions.note, `${IMPORT_NOTE}%`),
                  inArray(schema.pointsTransactions.customerId, existing.map((e) => e.id)),
                ),
              )
          ).map((r) => r.id)
        : [],
    );

    const fresh: typeof rows = [];
    for (const r of rows) {
      const emailOwner = r.email ? byEmail.get(r.email) : undefined;
      let match = r.phone ? byPhone.get(r.phone) : undefined;
      // Same email but another phone number is another person, who keeps no email here.
      if (!match && emailOwner && (!r.phone || !emailOwner.phone)) match = emailOwner;
      if (!match) {
        fresh.push(emailOwner ? { ...r, email: null } : r);
        continue;
      }

      result.matched++;
      const patch: Partial<typeof c.$inferInsert> = {};
      if (r.name && !match.name) patch.name = r.name;
      if (r.birthday && !match.birthday) patch.birthday = r.birthday;
      if (r.phone && !match.phone) patch.phone = r.phone;
      if (r.email && !match.email && !emailOwner) patch.email = r.email;
      if (r.optIn && !match.marketingOptIn && !match.unsubscribedAt) patch.marketingOptIn = true;
      if (Object.keys(patch).length) {
        await tx.update(c).set(patch).where(eq(c.id, match.id));
        Object.assign(match, patch);
        if (patch.phone) byPhone.set(patch.phone, match);
        if (patch.email) byEmail.set(patch.email, match);
      }
      if (r.points === 0) continue;
      if (importedBefore.has(match.id)) {
        result.alreadyImported++;
        continue;
      }
      await applyPoints(tx, { orgId, customerId: match.id, points: r.points, type: "adjust", note });
      importedBefore.add(match.id);
      result.pointsAdded += r.points;
    }

    if (fresh.length === 0) return;
    const created = await tx
      .insert(c)
      .values(
        fresh.map((r) => ({
          orgId,
          name: r.name,
          phone: r.phone,
          email: r.email,
          birthday: r.birthday,
          marketingOptIn: r.optIn,
          homeLocationId: opts.homeLocationId ?? null,
          pointsBalance: r.points,
          lifetimePoints: r.points,
        })),
      )
      .returning({ id: c.id, points: c.pointsBalance });
    result.created = created.length;
    const ledger = created.filter((r) => r.points > 0);
    if (ledger.length) {
      await tx
        .insert(schema.pointsTransactions)
        .values(ledger.map((r) => ({ orgId, customerId: r.id, type: "adjust" as const, points: r.points, note })));
      result.pointsAdded += ledger.reduce((s, r) => s + r.points, 0);
    }
  });
  return result;
}
