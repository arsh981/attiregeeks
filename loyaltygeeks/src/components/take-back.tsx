import { PendingButton } from "./pending-button";
import { cx } from "./ui";

/** "Take back" for a purchase or check-in added by mistake. Opens a second button, so one stray tap does nothing. */
export function TakeBack({
  action,
  fields,
  points,
  dark,
}: {
  action: (fd: FormData) => Promise<void>;
  /** Hidden fields saying what to take back and where to return to. */
  fields: Record<string, string>;
  points: number;
  dark?: boolean;
}) {
  return (
    <details className="text-xs">
      <summary className={cx("cursor-pointer list-none font-medium whitespace-nowrap", dark ? "py-1 text-rose-200" : "text-red-600 hover:underline")}>Take back</summary>
      <form action={action} className="mt-1.5">
        {Object.entries(fields).map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
        <PendingButton className="rounded-lg bg-red-600 px-3 py-2 font-semibold whitespace-nowrap text-white">Yes, remove {points.toLocaleString("en-US")} pts</PendingButton>
      </form>
    </details>
  );
}
