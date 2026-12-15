import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { verifyPassword } from "@/lib/auth-hash";
import { createBusiness } from "@/server/onboarding";
import { createPasswordResetLink, findSetupToken, recoverAdminLogin, redeemSetupToken } from "@/server/platform";

const newOwner = async () => {
  const email = `reset-${randomUUID()}@test.dev`;
  const r = await createBusiness({ businessName: "Reset Cafe", locationName: "Main", ownerName: "Rae", email, password: "oldpassword1" });
  return { email, userId: r.user.id };
};

describe("password reset", () => {
  it("gives a one-time link that sets a new password and logs out old sessions", async () => {
    const { email, userId } = await newOwner();
    await db.insert(schema.sessions).values({ id: `s-${randomUUID()}`, userId, expiresAt: new Date(Date.now() + 86_400_000) });
    const link = (await createPasswordResetLink(email.toUpperCase()))!;
    expect(link.user.id).toBe(userId);
    expect(await findSetupToken(link.token)).not.toBeNull();

    await redeemSetupToken(link.token, "brandnewpass1");
    const [u] = await db.select().from(schema.users).where(eq(schema.users.id, userId));
    expect(await verifyPassword("brandnewpass1", u.passwordHash)).toBe(true);
    expect(await db.select().from(schema.sessions).where(eq(schema.sessions.userId, userId))).toHaveLength(0);
    await expect(redeemSetupToken(link.token, "anotherpass1")).rejects.toThrow(/expired or was already used/);
  });

  it("says nothing for unknown emails and limits links to 3 an hour", async () => {
    expect(await createPasswordResetLink(`nobody-${randomUUID()}@test.dev`)).toBeNull();
    const { email } = await newOwner();
    for (let i = 0; i < 3; i++) expect(await createPasswordResetLink(email)).not.toBeNull();
    expect(await createPasswordResetLink(email)).toBeNull();
  });

  it("lets a platform admin recover with the recovery code only", async () => {
    const { email } = await newOwner();
    process.env.PLATFORM_ADMIN_EMAILS = email;
    process.env.ADMIN_RECOVERY_CODE = "a-long-recovery-code-123";
    expect(await recoverAdminLogin(email, "wrong-code-wrong-code")).toBeNull();
    const token = await recoverAdminLogin(email, "a-long-recovery-code-123");
    expect(token && (await findSetupToken(token))?.email).toBe(email);

    const other = await newOwner();
    expect(await recoverAdminLogin(other.email, "a-long-recovery-code-123")).toBeNull();

    process.env.ADMIN_RECOVERY_CODE = "short";
    expect(await recoverAdminLogin(email, "short")).toBeNull();
    delete process.env.ADMIN_RECOVERY_CODE;
    process.env.PLATFORM_ADMIN_EMAILS = "";
  });

  it("creates the admin's account when the admin email has none yet", async () => {
    const email = `admin-${randomUUID()}@test.dev`;
    process.env.PLATFORM_ADMIN_EMAILS = email;
    process.env.ADMIN_RECOVERY_CODE = "a-long-recovery-code-123";
    const token = await recoverAdminLogin(` ${email.toUpperCase()} `, "a-long-recovery-code-123");
    expect(token && (await findSetupToken(token))?.email).toBe(email);
    delete process.env.ADMIN_RECOVERY_CODE;
    process.env.PLATFORM_ADMIN_EMAILS = "";
  });
});
