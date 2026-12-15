import Link from "next/link";
import { logoutAction } from "./actions";

export function AdminNav({ active }: { active: string }) {
  const links = [
    ["/admin", "Orders"],
    ["/admin/products", "Products"],
    ["/admin/reviews", "Reviews"],
    ["/admin/subscribers", "Subscribers"],
    ["/admin/theme", "Theme"],
    ["/admin/pages", "Pages"],
    ["/admin/setup", "Setup"],
  ];
  return (
    <div className="mb-8 flex flex-wrap items-center gap-2 border-b border-black/5 pb-4">
      {links.map(([href, label]) => (
        <Link key={href} href={href} className={`rounded-full px-4 py-1.5 text-sm ${active === href ? "bg-ink text-white" : "hover:bg-neutral-100"}`}>
          {label}
        </Link>
      ))}
      <form action={logoutAction} className="ml-auto">
        <button className="text-sm text-neutral-500 underline">Sign out</button>
      </form>
    </div>
  );
}
