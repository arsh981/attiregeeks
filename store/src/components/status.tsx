import type { schema } from "@/db";
import { orderSteps } from "@/lib/after-order";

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

/** Order placed, being made, on its way: a bar for each, filled up to where the shipment is. */
export function Steps({ f }: { f: F }) {
  const steps = orderSteps(f);
  if (!steps) return null;
  return (
    <ol className="mt-4 grid grid-cols-3 gap-2 text-[13px]">
      {steps.labels.map((label, i) => (
        <li key={label} aria-current={i === steps.current ? "step" : undefined} className={i > steps.current ? "text-mute" : "text-bark"}>
          <span className={`mb-2 block h-1 rounded-full ${i > steps.current ? "bg-line" : "bg-bark"}`} />
          <span className={i === steps.current ? "font-semibold" : ""}>{label}</span>
        </li>
      ))}
    </ol>
  );
}

export function Tracking({ f }: { f: F }) {
  if (f.status !== "shipped") return null;
  return (
    <div className="mt-4 text-sm">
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
