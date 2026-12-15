import type { schema } from "@/db";

type F = typeof schema.fulfillments.$inferSelect;

const LABEL: Record<F["status"], string> = {
  pending: "Preparing",
  submitted: "Being made",
  on_hold: "Delayed, we're on it",
  failed: "Delayed, we're on it",
  shipped: "Shipped",
  canceled: "Canceled",
};

export function customerStatus(f: F) {
  if (f.kind === "manual" && f.status === "pending") return "Packing";
  return LABEL[f.status];
}

export function Tracking({ f }: { f: F }) {
  if (f.status !== "shipped") return null;
  return (
    <div className="mt-1 text-sm">
      {f.carrier && <span>{f.carrier} </span>}
      {f.trackingUrl ? (
        <a href={f.trackingUrl} target="_blank" rel="noreferrer" className="font-medium underline">
          {f.trackingNumber ?? "Track package"}
        </a>
      ) : (
        f.trackingNumber && <span className="font-medium">{f.trackingNumber}</span>
      )}
    </div>
  );
}
