import { Badge } from "@/components/ui";

const tones = { received: "amber", preparing: "blue", ready: "green", completed: "gray", cancelled: "red" } as const;

export function StatusBadge({ status }: { status: keyof typeof tones }) {
  return <Badge tone={tones[status]}>{status[0].toUpperCase() + status.slice(1)}</Badge>;
}
