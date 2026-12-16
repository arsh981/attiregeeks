import { count, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { isAdmin } from "@/lib/admin-auth";
import { orderTabCounts } from "@/server/admin-lists";
import { logoutAction } from "./actions";
import { AdminSidebar } from "./_ui/sidebar";

export const metadata = { robots: { index: false } };

/** Sidebar shell for every admin page. The sign-in page shows without it. */
export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  if (!(await isAdmin())) return <div className="min-h-screen bg-neutral-50">{children}</div>;
  const [tabs, [{ n: reviews }]] = await Promise.all([orderTabCounts(), db.select({ n: count() }).from(schema.reviews).where(eq(schema.reviews.published, false))]);
  return (
    <div className="min-h-screen bg-neutral-50">
      <AdminSidebar badges={{ orders: (tabs.ship ?? 0) + (tabs.attention ?? 0), reviews }} logout={logoutAction} />
      <main className="lg:pl-64">
        <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-10 lg:py-10">{children}</div>
      </main>
    </div>
  );
}
