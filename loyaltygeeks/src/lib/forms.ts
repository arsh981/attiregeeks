import { redirect } from "next/navigation";

export const str = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === "string" ? v.trim() : "";
};
export const optStr = (fd: FormData, k: string) => str(fd, k) || null;
export const int = (fd: FormData, k: string) => {
  const v = str(fd, k);
  if (v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : null;
};
/** "12.50" -> 1250 */
export const cents = (fd: FormData, k: string) => {
  const v = str(fd, k).replace(/[$₹,\s]/g, "");
  if (!v) return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
};
export const bool = (fd: FormData, k: string) => fd.get(k) === "on" || fd.get(k) === "true";

/**
 * Redirect back with a flash message in the URL. `at` makes each one a new address, so saving
 * twice with the same result still shows the message again.
 */
export function back(path: string, msg: string, kind: "msg" | "error" = "msg"): never {
  const sep = path.includes("?") ? "&" : "?";
  redirect(`${path}${sep}${kind}=${encodeURIComponent(msg)}&at=${Date.now()}`);
}

export function errMsg(e: unknown) {
  return e instanceof Error ? e.message : "Something went wrong";
}

/** Read ?msg= / ?error= from page searchParams. */
export function flashFrom(sp: Record<string, string | string[] | undefined>) {
  const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
  return { msg: one(sp.msg), error: one(sp.error), id: one(sp.at) };
}
