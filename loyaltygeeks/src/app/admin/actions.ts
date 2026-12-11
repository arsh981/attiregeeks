"use server";

import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import {
  ADMIN_ORG_COOKIE,
  checkSuperAdminPassword,
  createSession,
  destroySession,
  hashPassword,
  isSuperAdminEmail,
  requireSuperAdmin,
  superAdminEmail,
} from "@/lib/auth";
import { back, str } from "@/lib/forms";
import { deleteStore as removeStore, getStore } from "@/server/admin";

export async function adminLogin(fd: FormData) {
  if (!superAdminEmail()) back("/admin/login", "Admin login isn't set up yet. Add SUPER_ADMIN_EMAIL and SUPER_ADMIN_PASSWORD.", "error");
  const email = str(fd, "email").toLowerCase();
  const password = str(fd, "password");
  if (!isSuperAdminEmail(email) || !checkSuperAdminPassword(password)) {
    back("/admin/login", "Wrong email or password", "error");
  }
  // Sessions point at a user row, so make sure the admin has one.
  let [user] = await db.select().from(schema.users).where(eq(schema.users.email, email));
  if (!user) {
    [user] = await db
      .insert(schema.users)
      .values({ email, name: "Super admin", passwordHash: await hashPassword(password) })
      .returning();
  }
  (await cookies()).delete(ADMIN_ORG_COOKIE);
  await createSession(user.id);
  redirect("/admin");
}

export async function adminLogout() {
  (await cookies()).delete(ADMIN_ORG_COOKIE);
  await destroySession();
  redirect("/admin/login");
}

/** Open a business's dashboard as its owner. */
export async function openStore(fd: FormData) {
  await requireSuperAdmin();
  const org = await getStore(str(fd, "orgId"));
  if (!org) back("/admin", "That business no longer exists", "error");
  (await cookies()).set(ADMIN_ORG_COOKIE, org.id, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 8 * 3600,
  });
  redirect("/dashboard");
}

export async function exitStore() {
  (await cookies()).delete(ADMIN_ORG_COOKIE);
  redirect("/admin");
}

export async function deleteStore(fd: FormData) {
  await requireSuperAdmin();
  const org = await getStore(str(fd, "orgId"));
  if (!org) back("/admin", "That business no longer exists", "error");
  if (str(fd, "confirm") !== org.name) back("/admin", `Type "${org.name}" exactly to delete it`, "error");
  await removeStore(org.id);
  back("/admin", `Deleted ${org.name}`);
}
