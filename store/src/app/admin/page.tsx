import { redirect } from "next/navigation";

/**
 * Plain /admin only forwards. Browsers that visited the old Shopify store
 * remember Shopify's permanent redirect for this exact address, so the
 * dashboard itself lives at /admin/home and every link and email points there.
 */
export default async function AdminIndex({ searchParams }: PageProps<"/admin">) {
  const { tab } = await searchParams;
  if (typeof tab === "string") redirect(`/admin/orders?tab=${encodeURIComponent(tab)}`);
  redirect("/admin/home");
}
