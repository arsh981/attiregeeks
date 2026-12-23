import type { MyBusiness } from "@/server/team";

/** "Manager · Downtown only" */
export function businessHint(b: MyBusiness) {
  const role = b.role[0]!.toUpperCase() + b.role.slice(1);
  return [role, b.location && `${b.location} only`, !b.access && "not active"].filter(Boolean).join(" · ");
}
