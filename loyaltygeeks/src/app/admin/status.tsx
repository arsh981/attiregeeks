import { Badge } from "@/components/ui";

/** Whether a business can use the app: paused, full access, or where its trial stands. */
export function AccessBadge({ b }: { b: { suspended: boolean; plan: "trial" | "active"; ok: boolean; daysLeft: number | null } }) {
  if (b.suspended) return <Badge tone="red">Paused</Badge>;
  if (b.plan === "active") return <Badge tone="green">Full access</Badge>;
  if (!b.ok) return <Badge tone="gray">Trial ended</Badge>;
  if (b.daysLeft === null) return <Badge tone="blue">Trial</Badge>;
  return <Badge tone={b.daysLeft <= 3 ? "amber" : "blue"}>Trial · {b.daysLeft}d left</Badge>;
}
