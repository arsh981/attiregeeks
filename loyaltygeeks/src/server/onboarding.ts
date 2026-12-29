import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { hashPassword } from "@/lib/auth-hash";
import { ensureAutomations } from "./automations";
import { newLocationLink, newOrgLink } from "./store-links";

export async function createBusiness(input: {
  businessName: string;
  locationName: string;
  ownerName: string;
  email: string;
  password: string;
  /** Make someone who already has a login the owner (they keep their password) instead of refusing. */
  allowExistingOwner?: boolean;
}) {
  const email = input.email.trim().toLowerCase();
  const [exists] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email));
  if (exists && !input.allowExistingOwner) throw new Error("An account with that email already exists");
  const passwordHash = await hashPassword(input.password);

  const result = await db.transaction(async (tx) => {
    const slug = await newOrgLink(tx, input.businessName);
    const [org] = await tx.insert(schema.organizations).values({ name: input.businessName.trim(), slug }).returning();
    const [loc] = await tx
      .insert(schema.locations)
      .values({ orgId: org.id, name: input.locationName.trim(), slug: await newLocationLink(tx, org, input.locationName) })
      .returning();
    let [user] = await tx.select().from(schema.users).where(eq(schema.users.email, email));
    if (!user) [user] = await tx.insert(schema.users).values({ email, name: input.ownerName.trim(), passwordHash }).returning();
    await tx.insert(schema.memberships).values({ userId: user.id, orgId: org.id, role: "owner" });
    return { org, loc, user };
  });
  await ensureAutomations(result.org.id);
  return { ...result, isNewUser: !exists };
}
